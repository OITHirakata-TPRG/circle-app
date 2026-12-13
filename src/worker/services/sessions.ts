// 回(確定済みの予定。docs/01-functional.md の6章、docs/04-api.md の6章)。
// 確定・変更・取消の通知の送信は、段階④で実装する。それまでは、通知の結果は、常に `skipped`。

import { computeNotifyAt, DEFAULT_NOTIFY_HOUR, inheritNotifyHour } from '../../shared/session'
import {
  endOfNextMonth,
  isValidDate,
  periodOf,
  startAtFrom,
  toJstDate,
  toJstTime,
  todayJst,
} from '../../shared/time'
import type {
  Audience,
  CalendarSession,
  NoticeResult,
  SessionInput,
  SessionPreview,
  SessionResult,
} from '../../shared/types'
import { listMembers, type GameRow } from '../db/games'
import {
  deleteSession,
  findSession,
  insertSession,
  isUniqueViolation,
  listCalendar,
  listCalendarMembers,
  listConflicts,
  listStatusesOn,
  slotTaken,
  updateSession,
  type SessionRow,
  type SessionWrite,
} from '../db/game-sessions'
import { errors } from '../lib/errors'
import { newId } from '../lib/ids'
import { recordWebAudit } from './audit'
import { sendNotice, sessionRecipients } from './notify'
import type { Deps } from './deps'
import { authorizeGameManage } from './permissions'
import { assertRange } from './range'
import { toSessionDetails } from './session-detail'
import { requireGame } from './games'
import type { DbUser } from './sync-plan'
import { toUserSummary } from './user-summary'

/** 変更の入力。変更する項目だけを送る。 */
export type SessionPatch = Partial<SessionInput>

/** 入力できる日付は、今日〜翌月末。開始日時は、現在より後(6.2) */
function resolveStart(deps: Deps, date: string, startTime: string, checkFuture: boolean): number {
  const today = todayJst(deps.now)
  if (!isValidDate(date)) throw errors.validation('日付の形式が正しくありません')
  if (date < today || date > endOfNextMonth(today)) throw errors.outOfRange()
  const startAt = startAtFrom(date, startTime)
  if (startAt === null) throw errors.validation('時刻の形式が正しくありません')
  if (checkFuture && startAt <= deps.now)
    throw errors.validation('開始日時は、現在より後にしてください')
  return startAt
}

/** 限定の回の参加者: 卓のメンバーの中から選ぶ。GMは、必ず含める。 */
async function resolveParticipants(
  deps: Deps,
  game: GameRow,
  audience: Audience,
  memberIds: string[] | undefined,
): Promise<string[]> {
  if (audience === 'all') return []
  const members = new Set((await listMembers(deps.db, game.id)).map((member) => member.id))
  const ids = new Set(memberIds ?? [])
  if (game.gmUserId) ids.add(game.gmUserId)
  if (ids.size === 0) throw errors.validation('参加者を選んでください')
  for (const id of ids) {
    if (!members.has(id)) throw errors.validation('卓のメンバーではない人が含まれています')
  }
  return [...ids]
}

/** 確定前の確認(6.2)。何も保存しない。 */
export async function previewSession(
  deps: Deps,
  user: DbUser,
  gameId: string,
  input: SessionInput,
): Promise<SessionPreview> {
  const game = await requireGame(deps, gameId)
  await authorizeGameManage(deps, user, game)

  const startAt = resolveStart(deps, input.date, input.startTime, true)
  const period = periodOf(startAt)
  const audience = input.audience ?? 'all'
  const members = await listMembers(deps.db, gameId)
  const participantIds =
    audience === 'all'
      ? members.map((member) => member.id)
      : await resolveParticipants(deps, game, audience, input.memberIds)
  const participants = members.filter((member) => participantIds.includes(member.id))

  const [statuses, conflicts] = await Promise.all([
    listStatusesOn(deps.db, participantIds, input.date),
    listConflicts(deps.db, participantIds, gameId, input.date, period),
  ])
  const statusOf = new Map(
    statuses.map((row) => [row.userId, period === 'day' ? row.dayStatus : row.nightStatus]),
  )
  const byId = new Map(participants.map((member) => [member.id, member]))

  return {
    startAt,
    period,
    notifyAt: computeNotifyAt(
      startAt,
      input.notifyHour === undefined ? DEFAULT_NOTIFY_HOUR : input.notifyHour,
      deps.now,
    ),
    participants: participants.map(toUserSummary),
    warnings: {
      unavailable: participants
        .filter((member) => statusOf.get(member.id) === 'ng')
        .map(toUserSummary),
      conflicts: conflicts.flatMap(({ userId, gameName }) => {
        const member = byId.get(userId)
        return member ? [{ user: toUserSummary(member), gameName }] : []
      }),
      unanswered: participants.filter((member) => !statusOf.get(member.id)).map(toUserSummary),
    },
  }
}

async function saveWithSlotCheck(run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (error) {
    // 事前の確認と書き込みの間に、同じ枠が作られた場合も、UNIQUE制約が守る
    if (isUniqueViolation(error)) throw errors.slotTaken()
    throw error
  }
}

export async function createSession(
  deps: Deps,
  user: DbUser,
  gameId: string,
  input: SessionInput,
): Promise<SessionResult> {
  const game = await requireGame(deps, gameId)
  const { byAdmin } = await authorizeGameManage(deps, user, game)

  const startAt = resolveStart(deps, input.date, input.startTime, true)
  const period = periodOf(startAt)
  const audience = input.audience ?? 'all'
  const participantIds = await resolveParticipants(deps, game, audience, input.memberIds)
  const write: SessionWrite = {
    date: toJstDate(startAt),
    period,
    startAt,
    audience,
    notifyAt: computeNotifyAt(
      startAt,
      input.notifyHour === undefined ? DEFAULT_NOTIFY_HOUR : input.notifyHour,
      deps.now,
    ),
  }
  if (await slotTaken(deps.db, gameId, write.date, period, null)) throw errors.slotTaken()

  const id = newId()
  await saveWithSlotCheck(() => insertSession(deps.db, id, gameId, write, participantIds, deps.now))
  await recordWebAudit(deps, user, {
    action: 'session.create',
    targetType: 'session',
    targetId: id,
    detail: { gameName: game.name, startAt, audience },
    byAdmin,
  })
  const row = await findSession(deps.db, gameId, id)
  const [session] = await toSessionDetails(deps, [row!], true)
  // 確定の通知(失敗しても、回の作成は成功)
  const notice =
    input.notice === false
      ? 'skipped'
      : await sendNotice(deps, game, await sessionRecipients(deps, game, row!), {
          type: 'confirm',
          startAt,
        })
  return { session: session!, notice }
}

export async function patchSession(
  deps: Deps,
  user: DbUser,
  gameId: string,
  sessionId: string,
  input: SessionPatch,
): Promise<SessionResult> {
  const game = await requireGame(deps, gameId)
  const { byAdmin } = await authorizeGameManage(deps, user, game)
  const current = await findSession(deps.db, gameId, sessionId)
  if (!current) throw errors.notFound()

  const startChanged = input.date !== undefined || input.startTime !== undefined
  const startAt = startChanged
    ? resolveStart(
        deps,
        input.date ?? current.date,
        input.startTime ?? toJstTime(current.startAt),
        true,
      )
    : current.startAt
  const startAtChanged = startAt !== current.startAt
  const audience = input.audience ?? current.audience
  const audienceTouched = input.audience !== undefined || input.memberIds !== undefined

  // 通知時刻を省略したら、今の通知時刻の「時」を引き継ぐ(開始日時だけを変えても、通知時刻は変わらない)
  const notifyHour =
    input.notifyHour === undefined ? inheritNotifyHour(current.notifyAt) : input.notifyHour
  const notifyChanged = input.notifyHour !== undefined
  const recomputeNotify = startAtChanged || notifyChanged
  const write: SessionWrite = {
    date: toJstDate(startAt),
    period: periodOf(startAt),
    startAt,
    audience,
    notifyAt: recomputeNotify ? computeNotifyAt(startAt, notifyHour, deps.now) : current.notifyAt,
  }
  if (
    (write.date !== current.date || write.period !== current.period) &&
    (await slotTaken(deps.db, gameId, write.date, write.period, sessionId))
  ) {
    throw errors.slotTaken()
  }

  // 参加者を触らなければ、そのまま(`'all'` から `'selected'` に変えるときは、選択が必要)
  const participantIds =
    audienceTouched || (audience === 'selected' && current.audience === 'all')
      ? await resolveParticipants(deps, game, audience, input.memberIds)
      : null

  await saveWithSlotCheck(() =>
    updateSession(deps.db, sessionId, gameId, write, {
      // 開始日時か通知時刻を変えたら、当日通知の状態をリセットする
      resetNotify: recomputeNotify,
      participantIds: participantIds === null ? null : audience === 'all' ? [] : participantIds,
    }),
  )
  await recordWebAudit(deps, user, {
    action: 'session.update',
    targetType: 'session',
    targetId: sessionId,
    detail: {
      gameName: game.name,
      before: { startAt: current.startAt, audience: current.audience },
      after: { startAt, audience },
    },
    byAdmin,
  })
  const row = (await findSession(deps.db, gameId, sessionId)) as SessionRow
  const [session] = await toSessionDetails(deps, [row], true)
  // 開始日時が変わったときだけ、変更の通知(通知時刻や参加者だけの変更では、送らない)
  const notice =
    !startAtChanged || input.notice === false
      ? 'skipped'
      : await sendNotice(deps, game, await sessionRecipients(deps, game, row), {
          type: 'change',
          oldStartAt: current.startAt,
          startAt,
        })
  return { session: session!, notice }
}

export async function cancelSession(
  deps: Deps,
  user: DbUser,
  gameId: string,
  sessionId: string,
  sendNoticeToThread = true,
): Promise<{ notice: NoticeResult }> {
  const game = await requireGame(deps, gameId)
  const { byAdmin } = await authorizeGameManage(deps, user, game)
  const current = await findSession(deps.db, gameId, sessionId)
  if (!current) throw errors.notFound()

  // 限定の回の参加者は、削除(CASCADE)で消えるので、先に取得する
  const recipients =
    sendNoticeToThread && game.notifyChannelId ? await sessionRecipients(deps, game, current) : []
  await deleteSession(deps.db, sessionId)
  await recordWebAudit(deps, user, {
    action: 'session.delete',
    targetType: 'session',
    targetId: sessionId,
    detail: { gameName: game.name, startAt: current.startAt },
    byAdmin,
  })
  const notice = sendNoticeToThread
    ? await sendNotice(deps, game, recipients, { type: 'cancel', startAt: current.startAt })
    : 'skipped'
  return { notice }
}

/** 全体のカレンダー(6.6): 進行中の卓の、確定済みの回。限定の回も含む。 */
export async function getCalendar(
  deps: Deps,
  user: Pick<DbUser, 'id'>,
  from: string,
  to: string,
): Promise<{ sessions: CalendarSession[] }> {
  assertRange(from, to)
  const rows = await listCalendar(deps.db, user.id, from, to)
  const members = await listCalendarMembers(
    deps.db,
    rows.map((row) => row.id),
  )
  return {
    sessions: rows.map((row) => ({
      ...row,
      members: (members.get(row.id) ?? []).map(toUserSummary),
    })),
  }
}
