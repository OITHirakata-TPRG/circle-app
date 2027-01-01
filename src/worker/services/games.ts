// 卓(docs/01-functional.md の5章、docs/04-api.md の5章)。

import { endOfNextMonth, todayJst } from '../../shared/time'
import type {
  AvailabilityResponse,
  GameDetail,
  GameListItem,
  GameStatus,
  NoticeResult,
} from '../../shared/types'
import { listMemberEntries, listMemberLocks } from '../db/availability'
import {
  countMembers,
  deleteGame,
  findGame,
  insertGame,
  listGames,
  listMembers,
  replaceMembers,
  updateGame,
  type GamePatch,
  type GameRow,
} from '../db/games'
import { listInRange, listPast, listUpcoming } from '../db/game-sessions'
import { findUserById, listActiveUsersByIds } from '../db/users'
import { errors } from '../lib/errors'
import { newId } from '../lib/ids'
import { recordWebAudit } from './audit'
import { assertNotifyChannel } from './forum'
import { sendGameCreatedNotice, sendGameEndedNotice } from './notify'
import type { Deps } from './deps'
import { authorizeAdmin, authorizeGameManage, canManageGame } from './permissions'
import { toSessionDetails } from './session-detail'
import type { DbUser } from './sync-plan'
import { toUserSummary } from './user-summary'

/** 過去の回の、1回の取得件数(既定) */
export const PAST_PAGE_SIZE = 5

export async function requireGame(deps: Deps, id: string): Promise<GameRow> {
  const game = await findGame(deps.db, id)
  if (!game) throw errors.notFound()
  return game
}

async function gmSummary(deps: Deps, gmUserId: string | null) {
  if (!gmUserId) return null
  const gm = await findUserById(deps.db, gmUserId)
  return gm && gm.leftAt === null ? toUserSummary(gm) : null
}

export async function getGameList(
  deps: Deps,
  user: Pick<DbUser, 'id'>,
  scope: 'mine' | 'all',
  status: GameStatus,
): Promise<GameListItem[]> {
  const rows = await listGames(deps.db, {
    status,
    mineOf: scope === 'mine' ? user.id : null,
    viewerId: user.id,
    today: todayJst(deps.now),
  })
  const gmIds = [
    ...new Set(rows.map((row) => row.game.gmUserId).filter((id): id is string => !!id)),
  ]
  const gms = new Map((await listActiveUsersByIds(deps.db, gmIds)).map((gm) => [gm.id, gm]))
  return rows.map(({ game, memberCount, next }) => {
    const gm = game.gmUserId ? gms.get(game.gmUserId) : undefined
    return {
      id: game.id,
      name: game.name,
      status: game.status,
      gm: gm ? toUserSummary(gm) : null,
      memberCount,
      notifyChannelSet: game.notifyChannelId !== null,
      next,
    }
  })
}

/** 在籍中のユーザーだけを許す。1人でも違えば、`validation_error`。 */
async function requireActiveUsers(deps: Deps, ids: string[]): Promise<DbUser[]> {
  const unique = [...new Set(ids)]
  const users = await listActiveUsersByIds(deps.db, unique)
  if (users.length !== unique.length)
    throw errors.validation('在籍していないユーザーが含まれています')
  return users
}

export type CreateGameInput = {
  name: string
  notifyChannelId?: string | null
  memberIds?: string[]
}

export async function createGame(
  deps: Deps,
  user: Pick<DbUser, 'id' | 'displayName'>,
  input: CreateGameInput,
): Promise<{ id: string }> {
  const memberIds = [...new Set([user.id, ...(input.memberIds ?? [])])]
  await requireActiveUsers(deps, memberIds)
  if (input.notifyChannelId) await assertNotifyChannel(deps, input.notifyChannelId)
  const id = newId()
  await insertGame(
    deps.db,
    {
      id,
      name: input.name,
      gmUserId: user.id,
      notifyChannelId: input.notifyChannelId ?? null,
      createdAt: deps.now,
    },
    memberIds,
  )
  await recordWebAudit(deps, user, {
    action: 'game.create',
    targetType: 'game',
    targetId: id,
    detail: { name: input.name, members: memberIds.length },
    byAdmin: false,
  })
  return { id }
}

/**
 * Webでの卓の作成(`POST /api/games`)。作成のあと、通知先があれば、Botの `/table` と同じ文面を、通知先のスレッドへ投稿する。
 * `notice: false` なら、投稿しない。投稿に失敗しても、卓の作成は成功として扱う。
 */
export async function createGameWithNotice(
  deps: Deps,
  user: DbUser,
  input: CreateGameInput & { notice?: boolean },
  origin: string,
): Promise<{ id: string; notice: NoticeResult }> {
  const { notice: wantNotice, ...rest } = input
  const { id } = await createGame(deps, user, rest)
  if (wantNotice === false || !rest.notifyChannelId) return { id, notice: 'skipped' }
  const members = await listMembers(deps.db, id)
  const notice = await sendGameCreatedNotice(
    deps,
    { id, name: rest.name, notifyChannelId: rest.notifyChannelId },
    user,
    members,
    origin,
  )
  return { id, notice }
}

export async function getGameDetail(deps: Deps, user: DbUser, id: string): Promise<GameDetail> {
  const game = await requireGame(deps, id)
  const today = todayJst(deps.now)
  const canManage = canManageGame(user, game)
  const [gm, members, upcoming, past] = await Promise.all([
    gmSummary(deps, game.gmUserId),
    listMembers(deps.db, id),
    listUpcoming(deps.db, id, today),
    listPast(deps.db, id, today, null, PAST_PAGE_SIZE + 1),
  ])
  const pastPage = past.slice(0, PAST_PAGE_SIZE)
  const [upcomingSessions, pastItems] = await Promise.all([
    toSessionDetails(deps, upcoming, canManage),
    toSessionDetails(deps, pastPage, canManage),
  ])
  return {
    id: game.id,
    name: game.name,
    status: game.status,
    gm,
    notify: game.notifyChannelId ? { channelId: game.notifyChannelId } : null,
    members: members.map(toUserSummary),
    upcomingSessions,
    pastSessions: {
      items: pastItems,
      nextCursor:
        past.length > PAST_PAGE_SIZE ? encodeCursor(pastPage[pastPage.length - 1]!.startAt) : null,
    },
    permissions: { canEdit: canManage, canManageSessions: canManage },
  }
}

// カーソルは、画面が中身を解釈しない不透明な文字列(開始日時から作る)
export const encodeCursor = (startAt: number) => btoa(`s:${startAt}`)
export function decodeCursor(cursor: string): number {
  try {
    const match = /^s:(\d{1,12})$/.exec(atob(cursor))
    if (match) return Number(match[1])
  } catch {
    // 下で、まとめて拒否する
  }
  throw errors.validation('カーソルが正しくありません')
}

export async function getPastSessions(
  deps: Deps,
  user: DbUser,
  id: string,
  before: string | undefined,
  limit: number,
) {
  const game = await requireGame(deps, id)
  const rows = await listPast(
    deps.db,
    id,
    todayJst(deps.now),
    before ? decodeCursor(before) : null,
    limit + 1,
  )
  const page = rows.slice(0, limit)
  return {
    items: await toSessionDetails(deps, page, canManageGame(user, game)),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]!.startAt) : null,
  }
}

export type UpdateGameInput = {
  name?: string
  status?: GameStatus
  notifyChannelId?: string | null
  gmUserId?: string
}

export async function patchGame(
  deps: Deps,
  user: DbUser,
  id: string,
  input: UpdateGameInput,
): Promise<void> {
  const game = await requireGame(deps, id)
  const { byAdmin } = await authorizeGameManage(deps, user, game)
  if (input.gmUserId !== undefined) {
    // GMの変更は、管理者だけ(GM自身でも、変更はできない)
    await authorizeAdmin(deps, user)
    await requireActiveUsers(deps, [input.gmUserId])
  }

  // 通知先は、変えるときだけ、Discordで確認する(同じ値のままなら、確認しない)
  if (input.notifyChannelId && input.notifyChannelId !== game.notifyChannelId) {
    await assertNotifyChannel(deps, input.notifyChannelId)
  }

  const patch: GamePatch = {}
  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  const set = <K extends keyof UpdateGameInput>(key: K, current: unknown) => {
    if (input[key] === undefined || input[key] === current) return false
    before[key] = current
    after[key] = input[key]
    return true
  }
  if (set('name', game.name)) patch.name = input.name
  if (set('notifyChannelId', game.notifyChannelId)) patch.notifyChannelId = input.notifyChannelId
  if (set('gmUserId', game.gmUserId)) patch.gmUserId = input.gmUserId
  if (set('status', game.status)) {
    patch.status = input.status
    // 終了にした時刻が、削除の起点。進行中に戻したら、空にする
    patch.endedAt = input.status === 'ended' ? deps.now : null
  }
  if (Object.keys(patch).length === 0) return

  await updateGame(deps.db, id, patch)
  await recordWebAudit(deps, user, {
    action: 'game.update',
    targetType: 'game',
    targetId: id,
    detail: { name: game.name, before, after },
    byAdmin,
  })
}

/**
 * Webでの卓の変更(`PATCH /api/games/:id`)。変更が「進行中 → 終了」になるときだけ、
 * 終了したことを通知先のスレッドへ投稿する(`notice: false` なら投稿しない)。
 * 通知先も一緒に変えたら、変更後の通知先へ投稿する。それ以外の変更は `notice: null`。
 * 投稿に失敗しても、卓の変更は成功として扱う。
 */
export async function patchGameWithNotice(
  deps: Deps,
  user: DbUser,
  id: string,
  input: UpdateGameInput & { notice?: boolean },
  origin: string,
): Promise<{ notice: NoticeResult | null }> {
  const { notice: wantNotice, ...rest } = input
  // 「進行中 → 終了」の判定は、patchGame の前に現在の状態を見て行う
  const before = await requireGame(deps, id)
  const becameEnded = rest.status === 'ended' && before.status !== 'ended'
  await patchGame(deps, user, id, rest)
  if (!becameEnded) return { notice: null }
  if (wantNotice === false) return { notice: 'skipped' }
  const notifyChannelId =
    rest.notifyChannelId === undefined ? before.notifyChannelId : rest.notifyChannelId
  if (!notifyChannelId) return { notice: 'skipped' }
  const members = await listMembers(deps.db, id)
  const notice = await sendGameEndedNotice(
    deps,
    { id, name: rest.name ?? before.name, notifyChannelId },
    members,
    origin,
  )
  return { notice }
}

export async function putMembers(
  deps: Deps,
  user: DbUser,
  id: string,
  userIds: string[],
): Promise<{ memberCount: number }> {
  const game = await requireGame(deps, id)
  const { byAdmin } = await authorizeGameManage(deps, user, game)
  const ids = [...new Set(userIds)]
  // GMは外せない(GM不在の卓は、GMの要件がない)
  if (game.gmUserId && !ids.includes(game.gmUserId)) throw errors.gmRequired()
  await requireActiveUsers(deps, ids)

  const before = new Set((await listMembers(deps.db, id)).map((member) => member.id))
  await replaceMembers(deps.db, id, ids)
  await recordWebAudit(deps, user, {
    action: 'game.members.update',
    targetType: 'game',
    targetId: id,
    detail: {
      name: game.name,
      added: ids.filter((userId) => !before.has(userId)).length,
      removed: [...before].filter((userId) => !ids.includes(userId)).length,
    },
    byAdmin,
  })
  return { memberCount: await countMembers(deps.db, id) }
}

export async function removeGame(deps: Deps, user: DbUser, id: string): Promise<void> {
  const game = await requireGame(deps, id)
  const { byAdmin } = await authorizeGameManage(deps, user, game)
  await deleteGame(deps.db, id)
  await recordWebAudit(deps, user, {
    action: 'game.delete',
    targetType: 'game',
    targetId: id,
    detail: { name: game.name },
    byAdmin,
  })
}

/** 卓の空き状況(5.8)。ログインしている全員が、他の卓も含めて見られる。 */
export async function getAvailability(
  deps: Deps,
  user: DbUser,
  id: string,
  from: string | undefined,
  to: string | undefined,
): Promise<AvailabilityResponse> {
  const game = await requireGame(deps, id)
  const today = todayJst(deps.now)
  const start = from ?? today
  const end = to ?? endOfNextMonth(today)
  const [members, entries, locks, sessions] = await Promise.all([
    listMembers(deps.db, id),
    listMemberEntries(deps.db, id, start, end),
    listMemberLocks(deps.db, id, start, end),
    listInRange(deps.db, id, start, end),
  ])
  return {
    members: members.map((member) => ({
      user: toUserSummary(member),
      entries: entries.get(member.id) ?? [],
      locks: locks.get(member.id) ?? [],
    })),
    sessions: await toSessionDetails(deps, sessions, canManageGame(user, game)),
  }
}
