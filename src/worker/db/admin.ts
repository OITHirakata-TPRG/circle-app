// 管理画面(docs/04-api.md の7章)の問い合わせ。SQLは、ここだけ。

import type { AdminStatus, AuditLogItem, GameStatus, SyncCounts } from '../../shared/types'
import { toDbUser, type UserRow } from './users'
import type { DbUser } from '../services/sync-plan'

type SyncRow = { created_at: number; source: 'cron' | 'web'; detail: string | null }

/** 最後の同期(`members.sync`)。成功・失敗は問わない。 */
export async function findLastSync(db: D1Database): Promise<AdminStatus['lastSync']> {
  const row = await db
    .prepare(
      `SELECT created_at, source, detail FROM audit_logs WHERE action = 'members.sync'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .first<SyncRow>()
  if (!row) return null
  let parsed: { ok?: boolean; counts?: SyncCounts; error?: string } = {}
  try {
    parsed = row.detail ? (JSON.parse(row.detail) as typeof parsed) : {}
  } catch {
    // 壊れた要約は、失敗扱いにしない(件数なしで返す)
  }
  return {
    at: row.created_at,
    source: row.source,
    ok: parsed.ok !== false,
    counts: parsed.counts ?? null,
    error: parsed.error ?? null,
  }
}

/** 最後に成功した同期の時刻。なければ null。 */
export async function findLastSuccessfulSyncAt(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare(
      `SELECT created_at FROM audit_logs
       WHERE action = 'members.sync' AND COALESCE(json_extract(detail, '$.ok'), 1) = 1
       ORDER BY created_at DESC LIMIT 1`,
    )
    .first<{ created_at: number }>()
  return row?.created_at ?? null
}

/** 猶予中のユーザー(資格を失ったあと、削除されるまで)。 */
export async function listGraceUsers(
  db: D1Database,
): Promise<{ displayName: string; leftAt: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT display_name, left_at FROM users WHERE left_at IS NOT NULL ORDER BY left_at LIMIT 200`,
    )
    .all<{ display_name: string; left_at: number }>()
  return results.map((row) => ({ displayName: row.display_name, leftAt: row.left_at }))
}

/** 通知の失敗(docs/03-data.md の7章): 試行が3回に達した回、または、開始を過ぎても送れていない回(直近7日)。 */
export async function listNotifyFailures(
  db: D1Database,
  now: number,
): Promise<AdminStatus['notifyFailures']> {
  const { results } = await db
    .prepare(
      `SELECT s.id, g.id AS game_id, g.name, s.start_at, s.notify_attempts, s.notify_error
       FROM game_sessions s JOIN games g ON g.id = s.game_id
       WHERE s.notified_at IS NULL AND s.notify_at IS NOT NULL
         AND g.status = 'active' AND g.notify_channel_id IS NOT NULL
         AND s.start_at >= ?1 - 7*86400
         AND (s.notify_attempts >= 3 OR (s.start_at <= ?1 AND s.notify_at <= ?1))
       ORDER BY s.start_at LIMIT 100`,
    )
    .bind(now)
    .all<{
      id: string
      game_id: string
      name: string
      start_at: number
      notify_attempts: number
      notify_error: string | null
    }>()
  return results.map((row) => ({
    sessionId: row.id,
    gameId: row.game_id,
    gameName: row.name,
    startAt: row.start_at,
    attempts: row.notify_attempts,
    error: row.notify_error,
  }))
}

/** GM不在の、進行中の卓。 */
export async function listGmlessGames(db: D1Database): Promise<{ id: string; name: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name FROM games WHERE gm_user_id IS NULL AND status = 'active' ORDER BY name LIMIT 100`,
    )
    .all<{ id: string; name: string }>()
  return results
}

export type AuditFilter = {
  limit: number
  /** カーソル(前のページの最後の行) */
  before: { at: number; id: string } | null
  actorId: string | null
  action: string | null
  /** 期間(UNIX秒)。`from` 以上、`to` 未満 */
  from: number | null
  to: number | null
}

/** 操作ログ(新しい順)。`limit + 1` 件を取り、次のページがあるかを判定する。 */
export async function listAuditLogs(db: D1Database, filter: AuditFilter): Promise<AuditLogItem[]> {
  const { results } = await db
    .prepare(
      `SELECT id, created_at, actor_id, actor_name, action, target_type, target_id, detail, by_admin, source
       FROM audit_logs
       WHERE (?1 IS NULL OR created_at < ?1 OR (created_at = ?1 AND id < ?2))
         AND (?3 IS NULL OR actor_id = ?3)
         AND (?4 IS NULL OR action = ?4)
         AND (?5 IS NULL OR created_at >= ?5)
         AND (?6 IS NULL OR created_at < ?6)
       ORDER BY created_at DESC, id DESC LIMIT ?7`,
    )
    .bind(
      filter.before?.at ?? null,
      filter.before?.id ?? '',
      filter.actorId,
      filter.action,
      filter.from,
      filter.to,
      filter.limit + 1,
    )
    .all<{
      id: string
      created_at: number
      actor_id: string
      actor_name: string
      action: string
      target_type: string
      target_id: string
      detail: string | null
      by_admin: number
      source: 'web' | 'discord' | 'cron'
    }>()
  return results.map((row) => ({
    id: row.id,
    at: row.created_at,
    actorId: row.actor_id,
    actorName: row.actor_name,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    detail: row.detail,
    byAdmin: row.by_admin === 1,
    source: row.source,
  }))
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`)

/** メンバー一覧(在籍していない人も含む)。名前の部分一致、階級、期で絞る。 */
export async function searchUsers(
  db: D1Database,
  filter: { q: string | null; rank: number | null; term: number | null },
): Promise<(DbUser & { createdAt: number })[]> {
  const { results } = await db
    .prepare(
      `SELECT id, discord_id, display_name, avatar, rank_level, term, is_admin, left_at, created_at
       FROM users
       WHERE (?1 IS NULL OR display_name LIKE ?1 ESCAPE '\\')
         AND (?2 IS NULL OR rank_level = ?2)
         AND (?3 IS NULL OR term = ?3)
       ORDER BY display_name LIMIT 200`,
    )
    .bind(filter.q === null ? null : `%${escapeLike(filter.q)}%`, filter.rank, filter.term)
    .all<UserRow & { created_at: number }>()
  return results.map((row) => ({ ...toDbUser(row), createdAt: row.created_at }))
}

export async function findUserCreatedAt(db: D1Database, userId: string): Promise<number | null> {
  const row = await db
    .prepare(`SELECT created_at FROM users WHERE id = ?1`)
    .bind(userId)
    .first<{ created_at: number }>()
  return row?.created_at ?? null
}

/** そのメンバーが参加している卓。 */
export async function listUserGames(
  db: D1Database,
  userId: string,
): Promise<{ id: string; name: string; status: GameStatus; isGm: boolean }[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.name, g.status, (g.gm_user_id = ?1) AS is_gm
       FROM game_members m JOIN games g ON g.id = m.game_id
       WHERE m.user_id = ?1 ORDER BY g.status, g.name LIMIT 200`,
    )
    .bind(userId)
    .all<{ id: string; name: string; status: GameStatus; is_gm: number }>()
  return results.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status,
    isGm: row.is_gm === 1,
  }))
}

/** そのメジャー・しきい値の、Node.jsのEOLの通知を、すでに送ったか。 */
export async function findEolNotice(
  db: D1Database,
  major: number,
  threshold: number,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found FROM audit_logs
       WHERE action = 'node.eol.notice'
         AND json_extract(detail, '$.major') = ?1 AND json_extract(detail, '$.threshold') = ?2
       LIMIT 1`,
    )
    .bind(major, threshold)
    .first()
  return row !== null
}
