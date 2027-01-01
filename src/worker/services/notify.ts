// 通知の送信(docs/01-functional.md の8章、docs/06-internals.md の8章)。文面は `shared/notify-text.ts`。

import {
  cancelText,
  changeText,
  confirmText,
  formatStart,
  gameCreatedText,
  gameEndedText,
  reminderText,
} from '../../shared/notify-text'
import type { NoticeResult } from '../../shared/types'
import { listCalendarMembers, listParticipants } from '../db/game-sessions'
import {
  findSessionForNotify,
  listDueSessions,
  MAX_ATTEMPTS,
  recordNotifyFailed,
  recordNotifySent,
  dismissNotify,
} from '../db/notify'
import { listMembers, type GameRow } from '../db/games'
import { DiscordError } from '../discord/types'
import { errors } from '../lib/errors'
import { log } from '../lib/log'
import { notifyAdmins } from './admin-channel'
import { recordWebAudit } from './audit'
import type { Deps } from './deps'
import { authorizeAdmin } from './permissions'
import type { DbUser } from './sync-plan'

export type NoticeKind =
  | { type: 'confirm'; startAt: number }
  | { type: 'change'; oldStartAt: number; startAt: number }
  | { type: 'cancel'; startAt: number }

/** 回の参加者(在籍中)。「全員」の回は卓のメンバー全員、限定の回は選ばれた人。 */
export async function sessionRecipients(
  deps: Deps,
  game: Pick<GameRow, 'id'>,
  session: { id: string; audience: 'all' | 'selected' },
): Promise<DbUser[]> {
  return session.audience === 'all'
    ? listMembers(deps.db, game.id)
    : ((await listParticipants(deps.db, [session.id])).get(session.id) ?? [])
}

/**
 * 確定・変更・取消の通知を、通知先のスレッドへ送る(8.2)。通知先が未設定なら `skipped`。
 * 失敗しても例外にしない(操作は、成功として扱う)。再試行もしない。
 */
export async function sendNotice(
  deps: Deps,
  game: Pick<GameRow, 'name' | 'notifyChannelId'>,
  recipients: DbUser[],
  kind: NoticeKind,
): Promise<NoticeResult> {
  if (!game.notifyChannelId) return 'skipped'
  const discordIds = recipients.map((user) => user.discordId)
  const text =
    kind.type === 'confirm'
      ? confirmText(discordIds, game.name, kind.startAt, deps.origin)
      : kind.type === 'change'
        ? changeText(discordIds, game.name, kind.oldStartAt, kind.startAt, deps.origin)
        : cancelText(discordIds, game.name, kind.startAt, deps.origin)
  try {
    await deps.discord.postMessage(game.notifyChannelId, text, discordIds)
    return 'sent'
  } catch (error) {
    log('notice.failed', {
      kind: kind.type,
      reason: error instanceof DiscordError ? error.reason : 'unknown',
    })
    return 'failed'
  }
}

/**
 * Webで卓を作成したことを、通知先のスレッドへ投稿する(Botの `/table` の返信と同じ文面)。
 * 通知先が未設定なら `skipped`。失敗しても例外にしない(卓の作成は、成功として扱う)。
 */
export async function sendGameCreatedNotice(
  deps: Deps,
  game: Pick<GameRow, 'id' | 'name' | 'notifyChannelId'>,
  gm: DbUser,
  members: DbUser[],
  origin: string,
): Promise<NoticeResult> {
  if (!game.notifyChannelId) return 'skipped'
  const others = members.filter((user) => user.id !== gm.id)
  const mentions = [gm, ...others].map((user) => user.discordId)
  try {
    await deps.discord.postMessage(
      game.notifyChannelId,
      gameCreatedText({
        name: game.name,
        channelId: game.notifyChannelId,
        gmDiscordId: gm.discordId,
        memberDiscordIds: others.map((user) => user.discordId),
        link: `${origin}/games/${game.id}`,
      }),
      mentions,
    )
    return 'sent'
  } catch (error) {
    log('notice.failed', { kind: 'game_created', reason: reasonOf(error) })
    return 'failed'
  }
}

/**
 * Webで卓を終了卓にしたことを、通知先のスレッドへ投稿する(Botの `/end-table` の返信と同じ文面)。
 * 通知先が未設定なら `skipped`。失敗しても例外にしない(卓の変更は、成功として扱う)。
 */
export async function sendGameEndedNotice(
  deps: Deps,
  game: Pick<GameRow, 'id' | 'name' | 'notifyChannelId'>,
  recipients: DbUser[],
  origin: string,
): Promise<NoticeResult> {
  if (!game.notifyChannelId) return 'skipped'
  const discordIds = recipients.map((user) => user.discordId)
  try {
    await deps.discord.postMessage(
      game.notifyChannelId,
      gameEndedText({ name: game.name, link: `${origin}/games/${game.id}` }),
      discordIds,
    )
    return 'sent'
  } catch (error) {
    log('notice.failed', { kind: 'game_ended', reason: reasonOf(error) })
    return 'failed'
  }
}

const reasonOf = (error: unknown) => (error instanceof DiscordError ? error.reason : 'unknown')

/**
 * 毎時のCron: 当日(前日)の通知(06-internals.md の8.1)。例外は投げない。
 * 最大20件。429(または、外部リクエストの上限)が返ったら、その回を打ち切る。
 */
export async function runHourlyNotify(deps: Deps): Promise<{ sent: number; failed: number }> {
  const due = await listDueSessions(deps.db, deps.now)
  if (due.length === 0) return { sent: 0, failed: 0 }
  const recipients = await listCalendarMembers(
    deps.db,
    due.map((session) => session.id),
  )

  let sent = 0
  let failed = 0
  for (const session of due) {
    const users = recipients.get(session.id) ?? []
    const discordIds = users.map((user) => user.discordId)
    try {
      await deps.discord.postMessage(
        session.channelId,
        reminderText(discordIds, session.gameName, session.startAt, deps.now),
        discordIds,
      )
      await recordNotifySent(deps.db, session.id, deps.now)
      sent += 1
    } catch (error) {
      const reason = reasonOf(error)
      failed += 1
      const attempts = await recordNotifyFailed(deps.db, session.id, reason)
      log('notify.failed', { reason, attempts })
      // 3回目の失敗になったときだけ、管理用チャンネルへ、1回だけ知らせる
      if (attempts === MAX_ATTEMPTS) {
        await notifyAdmins(
          deps,
          `当日の通知を、${MAX_ATTEMPTS}回送れませんでした: ${session.gameName} ${formatStart(session.startAt)}(理由: ${reason})。管理画面から、手動で再送できます。`,
        )
      }
      if (reason === 'discord_429' || reason === 'discord_budget') break
    }
  }
  log('notify.result', { sent, failed })
  return { sent, failed }
}

/** 管理者による、当日通知の手動の再送(7.5)。通知日時や試行回数の上限は、無視する。 */
export async function resendNotify(deps: Deps, user: DbUser, sessionId: string): Promise<void> {
  await authorizeAdmin(deps, user)
  const session = await findSessionForNotify(deps.db, sessionId)
  if (!session) throw errors.notFound()
  if (session.notifyAt === null) throw errors.noticeDisabled()
  if (!session.channelId) throw errors.validation('この卓は、通知先が未設定です')
  if (session.startAt <= deps.now) throw errors.validation('開始を過ぎた回には、送れません')

  const users = await sessionRecipients(deps, { id: session.gameId }, session)
  const discordIds = users.map((member) => member.discordId)
  try {
    await deps.discord.postMessage(
      session.channelId,
      reminderText(discordIds, session.gameName, session.startAt, deps.now),
      discordIds,
    )
  } catch (error) {
    await recordNotifyFailed(deps.db, sessionId, reasonOf(error))
    throw error
  }
  await recordNotifySent(deps.db, sessionId, deps.now)
  await recordWebAudit(deps, user, {
    action: 'session.notify.resend',
    targetType: 'session',
    targetId: sessionId,
    detail: { gameName: session.gameName, startAt: session.startAt },
    byAdmin: true,
  })
}

/** 失敗した通知を、一覧から削除する(その回は、当日通知なしになる)。通知は送らない。 */
export async function dismissNotifyFailure(
  deps: Deps,
  user: DbUser,
  sessionId: string,
): Promise<void> {
  await authorizeAdmin(deps, user)
  const session = await findSessionForNotify(deps.db, sessionId)
  if (!session) throw errors.notFound()
  if (!(await dismissNotify(deps.db, sessionId))) throw errors.noticeDisabled()
  await recordWebAudit(deps, user, {
    action: 'session.notify.dismiss',
    targetType: 'session',
    targetId: sessionId,
    detail: { gameName: session.gameName, startAt: session.startAt },
    byAdmin: true,
  })
}
