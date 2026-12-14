// 回(`game_sessions`)と、限定の参加者(`session_members`)。SQLは、ここだけ。

import type { Audience, Period } from '../../shared/types'
import type { DbUser } from '../services/sync-plan'
import { toMember } from './games'

export type SessionRow = {
  id: string
  gameId: string
  date: string
  period: Period
  startAt: number
  audience: Audience
  notifyAt: number | null
  notifiedAt: number | null
  notifyAttempts: number
  notifyError: string | null
}

type SessionRecord = {
  id: string
  game_id: string
  date: string
  day_or_night: Period
  start_at: number
  audience: Audience
  notify_at: number | null
  notified_at: number | null
  notify_attempts: number
  notify_error: string | null
}

const COLUMNS = `id, game_id, date, day_or_night, start_at, audience, notify_at, notified_at, notify_attempts, notify_error`

const toSession = (row: SessionRecord): SessionRow => ({
  id: row.id,
  gameId: row.game_id,
  date: row.date,
  period: row.day_or_night,
  startAt: row.start_at,
  audience: row.audience,
  notifyAt: row.notify_at,
  notifiedAt: row.notified_at,
  notifyAttempts: row.notify_attempts,
  notifyError: row.notify_error,
})

export async function findSession(
  db: D1Database,
  gameId: string,
  sessionId: string,
): Promise<SessionRow | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM game_sessions WHERE id = ?1 AND game_id = ?2`)
    .bind(sessionId, gameId)
    .first<SessionRecord>()
  return row ? toSession(row) : null
}

/** これからの回(今日以降)。すべて返す(卓あたり、数十件まで)。 */
export async function listUpcoming(
  db: D1Database,
  gameId: string,
  today: string,
): Promise<SessionRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM game_sessions WHERE game_id = ?1 AND date >= ?2 ORDER BY start_at LIMIT 200`,
    )
    .bind(gameId, today)
    .all<SessionRecord>()
  return results.map(toSession)
}

/** 過去の回を、新しい順に。`before` は、この開始日時より前だけ。 */
export async function listPast(
  db: D1Database,
  gameId: string,
  today: string,
  before: number | null,
  limit: number,
): Promise<SessionRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM game_sessions
       WHERE game_id = ?1 AND date < ?2 AND (?3 IS NULL OR start_at < ?3)
       ORDER BY start_at DESC LIMIT ?4`,
    )
    .bind(gameId, today, before, limit)
    .all<SessionRecord>()
  return results.map(toSession)
}

export async function listInRange(
  db: D1Database,
  gameId: string,
  from: string,
  to: string,
): Promise<SessionRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM game_sessions
       WHERE game_id = ?1 AND date BETWEEN ?2 AND ?3 ORDER BY start_at LIMIT 200`,
    )
    .bind(gameId, from, to)
    .all<SessionRecord>()
  return results.map(toSession)
}

/** 限定の回の参加者(在籍中のみ)。複数の回を、1回で取得する。 */
export async function listParticipants(
  db: D1Database,
  sessionIds: string[],
): Promise<Map<string, DbUser[]>> {
  const bySession = new Map<string, DbUser[]>()
  if (sessionIds.length === 0) return bySession
  const { results } = await db
    .prepare(
      `SELECT sm.session_id, u.id, u.discord_id, u.display_name, u.avatar, u.rank_level, u.term, u.is_admin, u.left_at
       FROM session_members sm JOIN users u ON u.id = sm.user_id
       WHERE sm.session_id IN (SELECT value FROM json_each(?1)) AND u.left_at IS NULL
       ORDER BY u.display_name`,
    )
    .bind(JSON.stringify(sessionIds))
    .all<{ session_id: string } & Parameters<typeof toMember>[0]>()
  for (const row of results) {
    const list = bySession.get(row.session_id) ?? []
    list.push(toMember(row))
    bySession.set(row.session_id, list)
  }
  return bySession
}

export type SessionWrite = {
  date: string
  period: Period
  startAt: number
  audience: Audience
  notifyAt: number | null
}

/** 同じ卓の、同じ日・昼夜に、(`exceptId` 以外の)回があるか */
export async function slotTaken(
  db: D1Database,
  gameId: string,
  date: string,
  period: Period,
  exceptId: string | null,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found FROM game_sessions
       WHERE game_id = ?1 AND date = ?2 AND day_or_night = ?3 AND (?4 IS NULL OR id <> ?4)`,
    )
    .bind(gameId, date, period, exceptId)
    .first()
  return row !== null
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    /UNIQUE constraint failed/i.test(`${error.message} ${error.cause ?? ''}`)
  )
}

/** 回を作る。限定の回の参加者(GMを含む)も、同じ操作で保存する。 */
export async function insertSession(
  db: D1Database,
  id: string,
  gameId: string,
  write: SessionWrite,
  participantIds: string[],
  createdAt: number,
): Promise<void> {
  const statements = [
    db
      .prepare(
        `INSERT INTO game_sessions (id, game_id, date, day_or_night, start_at, audience, notify_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        id,
        gameId,
        write.date,
        write.period,
        write.startAt,
        write.audience,
        write.notifyAt,
        createdAt,
      ),
  ]
  if (write.audience === 'selected') {
    statements.push(
      db
        .prepare(
          `INSERT INTO session_members (session_id, game_id, user_id)
           SELECT ?1, ?2, value FROM json_each(?3)`,
        )
        .bind(id, gameId, JSON.stringify(participantIds)),
    )
  }
  await db.batch(statements)
}

/**
 * 回を更新する。`resetNotify` なら、当日通知の状態をリセットする。
 * `participantIds` を渡したときだけ、参加者を置き換える(`'all'` に変えたときは、空で渡して、行を消す)。
 */
export async function updateSession(
  db: D1Database,
  id: string,
  gameId: string,
  write: SessionWrite,
  options: { resetNotify: boolean; participantIds: string[] | null },
): Promise<void> {
  const statements = [
    db
      .prepare(
        `UPDATE game_sessions SET date = ?2, day_or_night = ?3, start_at = ?4, audience = ?5, notify_at = ?6,
           notified_at = CASE WHEN ?7 = 1 OR ?6 IS NULL THEN NULL ELSE notified_at END,
           notify_attempts = CASE WHEN ?7 = 1 OR ?6 IS NULL THEN 0 ELSE notify_attempts END,
           notify_error = CASE WHEN ?7 = 1 OR ?6 IS NULL THEN NULL ELSE notify_error END
         WHERE id = ?1`,
      )
      .bind(
        id,
        write.date,
        write.period,
        write.startAt,
        write.audience,
        write.notifyAt,
        options.resetNotify ? 1 : 0,
      ),
  ]
  if (options.participantIds !== null) {
    statements.push(db.prepare(`DELETE FROM session_members WHERE session_id = ?1`).bind(id))
    if (options.participantIds.length > 0) {
      statements.push(
        db
          .prepare(
            `INSERT INTO session_members (session_id, game_id, user_id)
             SELECT ?1, ?2, value FROM json_each(?3)`,
          )
          .bind(id, gameId, JSON.stringify(options.participantIds)),
      )
    }
  }
  await db.batch(statements)
}

export async function deleteSession(db: D1Database, id: string): Promise<void> {
  await db.prepare(`DELETE FROM game_sessions WHERE id = ?1`).bind(id).run()
}

// ---- 確定前の警告 ----

export type UserStatusRow = { userId: string; dayStatus: string | null; nightStatus: string | null }

/** 参加者の、その日の個人の予定(行がない人は、含まれない) */
export async function listStatusesOn(
  db: D1Database,
  userIds: string[],
  date: string,
): Promise<UserStatusRow[]> {
  if (userIds.length === 0) return []
  const { results } = await db
    .prepare(
      `SELECT user_id, day_status, night_status FROM user_schedules
       WHERE date = ?1 AND user_id IN (SELECT value FROM json_each(?2))`,
    )
    .bind(date, JSON.stringify(userIds))
    .all<{ user_id: string; day_status: string | null; night_status: string | null }>()
  return results.map((row) => ({
    userId: row.user_id,
    dayStatus: row.day_status,
    nightStatus: row.night_status,
  }))
}

/** 参加者のうち、その枠に、別の卓(進行中)の回がある人と、その卓名 */
export async function listConflicts(
  db: D1Database,
  userIds: string[],
  exceptGameId: string,
  date: string,
  period: Period,
): Promise<{ userId: string; gameName: string }[]> {
  if (userIds.length === 0) return []
  const { results } = await db
    .prepare(
      `SELECT m.user_id, g.name AS game_name
       FROM game_members m
       JOIN games g ON g.id = m.game_id AND g.status = 'active' AND g.id <> ?1
       JOIN game_sessions s ON s.game_id = g.id AND s.date = ?2 AND s.day_or_night = ?3
       WHERE m.user_id IN (SELECT value FROM json_each(?4))
         AND (s.audience = 'all'
              OR EXISTS (SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = m.user_id))
       ORDER BY g.name`,
    )
    .bind(exceptGameId, date, period, JSON.stringify(userIds))
    .all<{ user_id: string; game_name: string }>()
  return results.map((row) => ({ userId: row.user_id, gameName: row.game_name }))
}

// ---- カレンダー ----

/** 回の参加者(在籍中のみ)。「全員」の回は卓のメンバー、限定の回は選ばれた人。複数の回を、1回で取得する。 */
export async function listCalendarMembers(
  db: D1Database,
  sessionIds: string[],
): Promise<Map<string, DbUser[]>> {
  const bySession = new Map<string, DbUser[]>()
  if (sessionIds.length === 0) return bySession
  const { results } = await db
    .prepare(
      `SELECT s.id AS session_id, u.id, u.discord_id, u.display_name, u.avatar, u.rank_level, u.term, u.is_admin, u.left_at
       FROM game_sessions s JOIN users u ON u.left_at IS NULL AND (
         (s.audience = 'all' AND EXISTS (
            SELECT 1 FROM game_members m WHERE m.game_id = s.game_id AND m.user_id = u.id))
         OR (s.audience = 'selected' AND EXISTS (
            SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = u.id)))
       WHERE s.id IN (SELECT value FROM json_each(?1))
       ORDER BY u.display_name LIMIT 5000`,
    )
    .bind(JSON.stringify(sessionIds))
    .all<{ session_id: string } & Parameters<typeof toMember>[0]>()
  for (const row of results) {
    const list = bySession.get(row.session_id) ?? []
    list.push(toMember(row))
    bySession.set(row.session_id, list)
  }
  return bySession
}

export type CalendarRow = {
  id: string
  gameId: string
  gameName: string
  date: string
  period: Period
  startAt: number
  isParticipant: boolean
}

/** 期間内の、進行中の卓の、確定済みの回(限定の回も含む)。`isParticipant` は、`viewerId` が参加する回か。 */
export async function listCalendar(
  db: D1Database,
  viewerId: string,
  from: string,
  to: string,
): Promise<CalendarRow[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.game_id, g.name AS game_name, s.date, s.day_or_night AS period, s.start_at,
         ((s.audience = 'all' AND EXISTS (
             SELECT 1 FROM game_members m WHERE m.game_id = s.game_id AND m.user_id = ?3))
          OR (s.audience = 'selected' AND EXISTS (
             SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = ?3))) AS is_participant
       FROM game_sessions s JOIN games g ON g.id = s.game_id
       WHERE s.date BETWEEN ?1 AND ?2 AND g.status = 'active'
       ORDER BY s.date, s.start_at LIMIT 500`,
    )
    .bind(from, to, viewerId)
    .all<{
      id: string
      game_id: string
      game_name: string
      date: string
      period: Period
      start_at: number
      is_participant: number
    }>()
  return results.map((row) => ({
    id: row.id,
    gameId: row.game_id,
    gameName: row.game_name,
    date: row.date,
    period: row.period,
    startAt: row.start_at,
    isParticipant: row.is_participant === 1,
  }))
}

export type RemovableSession = { id: string; startAt: number; gameName: string }

/**
 * `/remove` の候補: 日付が `fromDate` 以降の回で、そのスレッド(`channelId`)を通知先にしている、進行中の卓のもの(開始の早い順)。
 * `gmUserId` を渡すと、そのGMの卓だけ(管理者は null で、すべて)。
 */
export async function listRemovableSessions(
  db: D1Database,
  fromDate: string,
  gmUserId: string | null,
  channelId: string,
  limit: number,
): Promise<RemovableSession[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.start_at, g.name AS game_name
       FROM game_sessions s JOIN games g ON g.id = s.game_id
       WHERE g.status = 'active' AND s.date >= ?1 AND (?2 IS NULL OR g.gm_user_id = ?2)
         AND g.notify_channel_id = ?3
       ORDER BY s.start_at LIMIT ?4`,
    )
    .bind(fromDate, gmUserId, channelId, limit)
    .all<{ id: string; start_at: number; game_name: string }>()
  return results.map((row) => ({ id: row.id, startAt: row.start_at, gameName: row.game_name }))
}

/** 回のIDから、卓のIDを引く(`/remove` は、回のIDだけを受け取る)。 */
export async function findSessionGameId(db: D1Database, sessionId: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT game_id FROM game_sessions WHERE id = ?1`)
    .bind(sessionId)
    .first<{ game_id: string }>()
  return row?.game_id ?? null
}
