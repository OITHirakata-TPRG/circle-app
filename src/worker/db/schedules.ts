// 個人の予定(`user_schedules`)と、予定のロール(自分が参加する回がある枠)。SQLは、ここだけ。

import type { Lock, ScheduleEntry } from '../../shared/types'

type EntryRow = {
  date: string
  day_status: 'ok' | 'ng' | null
  day_note: string | null
  night_status: 'ok' | 'ng' | null
  night_note: string | null
}

const toEntry = (row: EntryRow): ScheduleEntry => ({
  date: row.date,
  dayStatus: row.day_status,
  dayNote: row.day_note,
  nightStatus: row.night_status,
  nightNote: row.night_note,
})

/** 期間内の予定。未入力の日は、行がない。主キー(user_id, date)で足りる。 */
export async function listEntries(
  db: D1Database,
  userId: string,
  from: string,
  to: string,
): Promise<ScheduleEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT date, day_status, day_note, night_status, night_note FROM user_schedules
       WHERE user_id = ?1 AND date BETWEEN ?2 AND ?3 ORDER BY date`,
    )
    .bind(userId, from, to)
    .all<EntryRow>()
  return results.map(toEntry)
}

export async function findEntry(
  db: D1Database,
  userId: string,
  date: string,
): Promise<ScheduleEntry | undefined> {
  const row = await db
    .prepare(
      `SELECT date, day_status, day_note, night_status, night_note FROM user_schedules
       WHERE user_id = ?1 AND date = ?2`,
    )
    .bind(userId, date)
    .first<EntryRow>()
  return row ? toEntry(row) : undefined
}

/** 行を作る、または、全項目を置き換える。4項目がすべて空の行は、持てない(`deleteEntry` を使う)。 */
export async function saveEntry(
  db: D1Database,
  userId: string,
  entry: ScheduleEntry,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO user_schedules (user_id, date, day_status, day_note, night_status, night_note)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(user_id, date) DO UPDATE SET
         day_status = excluded.day_status, day_note = excluded.day_note,
         night_status = excluded.night_status, night_note = excluded.night_note`,
    )
    .bind(userId, entry.date, entry.dayStatus, entry.dayNote, entry.nightStatus, entry.nightNote)
    .run()
}

export async function deleteEntry(db: D1Database, userId: string, date: string): Promise<void> {
  await db
    .prepare(`DELETE FROM user_schedules WHERE user_id = ?1 AND date = ?2`)
    .bind(userId, date)
    .run()
}

/**
 * 予定のロック: 自分が参加する、進行中の卓の確定済みの回がある枠(別の卓も含む)。
 * `audience = 'all'` なら卓のメンバー全員、`'selected'` なら `session_members` に入っている人。
 */
export async function listLocks(
  db: D1Database,
  userId: string,
  from: string,
  to: string,
): Promise<Lock[]> {
  const { results } = await db
    .prepare(
      `SELECT s.date, s.day_or_night AS period, g.id AS game_id, g.name AS game_name, s.id AS session_id
       FROM game_sessions s JOIN games g ON g.id = s.game_id
       WHERE s.date BETWEEN ?1 AND ?2 AND g.status = 'active'
         AND ((s.audience = 'all' AND EXISTS (
                 SELECT 1 FROM game_members m WHERE m.game_id = s.game_id AND m.user_id = ?3))
           OR (s.audience = 'selected' AND EXISTS (
                 SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = ?3)))
       ORDER BY s.date, s.day_or_night, g.name`,
    )
    .bind(from, to, userId)
    .all<{
      date: string
      period: 'day' | 'night'
      game_id: string
      game_name: string
      session_id: string
    }>()
  return results.map((row) => ({
    date: row.date,
    period: row.period,
    gameId: row.game_id,
    gameName: row.game_name,
    sessionId: row.session_id,
  }))
}
