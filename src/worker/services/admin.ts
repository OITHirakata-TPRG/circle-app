// 管理(docs/04-api.md の7章)。`/api/circle/*` は、管理者のミドルウェアを通ったあとにだけ呼ばれる。

import { addDays, isValidDate, startAtFrom } from '../../shared/time'
import type {
  AdminMember,
  AdminMemberDetail,
  AdminStatus,
  RankInfo,
  AuditLogResponse,
  ScheduleResponse,
  SchedulePatch,
  SchedulePatchResponse,
} from '../../shared/types'
import {
  findLastSuccessfulSyncAt,
  findLastSync,
  findUserCreatedAt,
  listAuditLogs,
  listGmlessGames,
  listGraceUsers,
  listNotifyFailures,
  listUserGames,
  searchUsers,
} from '../db/admin'
import { listEntries } from '../db/schedules'
import { deleteUserSessions } from '../db/sessions'
import { findUserById } from '../db/users'
import { errors } from '../lib/errors'
import { recordWebAudit } from './audit'
import type { Deps } from './deps'
import { getMySchedule, patchMySchedule } from './schedules'
import { GRACE_SECONDS, type DbUser } from './sync-plan'
import { toUserSummary } from './user-summary'

/** 最後に成功した同期から、これ以上経っていたら、警告する(秒) */
const SYNC_STALE_SECONDS = 36 * 60 * 60

/** `GET /api/circle/status`(7.1) */
export async function getAdminStatus(
  deps: Deps,
  nodeEol: AdminStatus['nodeEol'],
): Promise<AdminStatus> {
  const { db, now } = deps
  const [lastSync, lastOkAt, grace, notifyFailures, gmlessGames] = await Promise.all([
    findLastSync(db),
    findLastSuccessfulSyncAt(db),
    listGraceUsers(db),
    listNotifyFailures(db, now),
    listGmlessGames(db),
  ])
  return {
    lastSync,
    // 一度も同期していない場合も、警告する
    syncStale: lastOkAt === null || now - lastOkAt >= SYNC_STALE_SECONDS,
    nodeEol,
    gracePeriod: grace.map((user) => ({
      displayName: user.displayName,
      leftAt: user.leftAt,
      deleteAt: user.leftAt + GRACE_SECONDS,
    })),
    notifyFailures,
    gmlessGames,
  }
}

export type LogQuery = {
  limit: number
  before?: string
  actor?: string
  action?: string
  from?: string
  to?: string
}

const encodeLogCursor = (at: number, id: string) => btoa(`${at}:${id}`)

function decodeLogCursor(cursor: string): { at: number; id: string } {
  try {
    const [at, ...rest] = atob(cursor).split(':')
    const id = rest.join(':')
    if (at && /^\d+$/.test(at) && id) return { at: Number(at), id }
  } catch {
    // 下で、まとめて拒否する
  }
  throw errors.validation('カーソルが正しくありません')
}

/** `GET /api/circle/logs`(7.3) */
export async function getAuditLogs(deps: Deps, query: LogQuery): Promise<AuditLogResponse> {
  for (const date of [query.from, query.to]) {
    if (date !== undefined && !isValidDate(date)) throw errors.validation('日付が正しくありません')
  }
  const from = query.from === undefined ? null : startAtFrom(query.from, '00:00')
  // `to` の日を含める(翌日の0時より前)
  const to = query.to === undefined ? null : startAtFrom(addDays(query.to, 1), '00:00')

  const rows = await listAuditLogs(deps.db, {
    limit: query.limit,
    before: query.before ? decodeLogCursor(query.before) : null,
    actorId: query.actor ?? null,
    action: query.action ?? null,
    from,
    to,
  })
  const items = rows.slice(0, query.limit)
  const last = items.at(-1)
  return {
    items,
    nextCursor: rows.length > query.limit && last ? encodeLogCursor(last.at, last.id) : null,
  }
}

const toAdminMember = (user: DbUser, createdAt: number): AdminMember => ({
  user: toUserSummary(user),
  discordId: user.discordId,
  isAdmin: user.isAdmin,
  leftAt: user.leftAt,
  createdAt,
})

/** `GET /api/circle/members`(7.4) */
export async function listAdminMembers(
  deps: Deps,
  filter: { q?: string; rank?: number; term?: number },
): Promise<{ items: AdminMember[] }> {
  const users = await searchUsers(deps.db, {
    q: filter.q ? filter.q : null,
    rank: filter.rank ?? null,
    term: filter.term ?? null,
  })
  return { items: users.map((user) => toAdminMember(user, user.createdAt)) }
}

async function requireUser(deps: Deps, userId: string): Promise<DbUser> {
  const user = await findUserById(deps.db, userId)
  if (!user) throw errors.notFound()
  return user
}

/** `GET /api/circle/members/:userId` */
export async function getAdminMember(deps: Deps, userId: string): Promise<AdminMemberDetail> {
  const user = await requireUser(deps, userId)
  const [createdAt, games] = await Promise.all([
    findUserCreatedAt(deps.db, userId),
    listUserGames(deps.db, userId),
  ])
  return { ...toAdminMember(user, createdAt ?? 0), games }
}

/** `GET /api/circle/members/:userId/schedule` */
export async function getMemberSchedule(
  deps: Deps,
  userId: string,
  from: string,
  to: string,
): Promise<ScheduleResponse> {
  await requireUser(deps, userId)
  return getMySchedule(deps, { id: userId }, from, to)
}

/** `PATCH /api/circle/members/:userId/schedule/:date`: 入出力は、自分の予定と同じ。操作ログに、変更前後を残す。 */
export async function patchMemberSchedule(
  deps: Deps,
  admin: DbUser,
  userId: string,
  date: string,
  patch: SchedulePatch,
): Promise<SchedulePatchResponse> {
  const target = await requireUser(deps, userId)
  const [before] = isValidDate(date) ? await listEntries(deps.db, userId, date, date) : []
  const result = await patchMySchedule(deps, { id: userId }, date, patch)
  await recordWebAudit(deps, admin, {
    action: 'schedule.admin_update',
    targetType: 'user',
    targetId: userId,
    detail: { name: target.displayName, date, before: before ?? null, after: result.entry },
    byAdmin: true,
  })
  return result
}

/** `POST /api/circle/members/:userId/logout`: 強制ログアウト(全セッションの削除)。 */
export async function forceLogout(deps: Deps, admin: DbUser, userId: string): Promise<void> {
  const target = await requireUser(deps, userId)
  await deleteUserSessions(deps.db, userId)
  await recordWebAudit(deps, admin, {
    action: 'user.force_logout',
    targetType: 'user',
    targetId: userId,
    detail: { name: target.displayName },
    byAdmin: true,
  })
}

/** `GET /api/circle/ranks`: 階級の番号と、ロールの名前(画面は、番号ではなく名前で表示する)。 */
export async function listRanks(deps: Deps): Promise<{ items: RankInfo[] }> {
  const roles = await deps.discord.listRoles()
  const names = new Map<number, string[]>()
  for (const role of roles) {
    const level = deps.config.rankRoleMap[role.id]
    if (level === undefined) continue
    names.set(level, [...(names.get(level) ?? []), role.name])
  }
  const items = [...names.entries()]
    .sort(([a], [b]) => a - b)
    .map(([level, list]) => ({ level, name: list.join(' / ') }))
  return { items }
}
