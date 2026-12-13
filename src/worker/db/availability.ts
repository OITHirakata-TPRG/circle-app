// 卓の空き状況: メンバーの個人の予定と、枠のロック(別の卓も含む)。SQLは、ここだけ。

import type { AvailabilityLock, Period, ScheduleEntry } from '../../shared/types'

/** メンバーの、期間内の個人の予定(未入力の日は、行がない)。 */
export async function listMemberEntries(
  db: D1Database,
  gameId: string,
  from: string,
  to: string,
): Promise<Map<string, ScheduleEntry[]>> {
  const { results } = await db
    .prepare(
      `SELECT sc.user_id, sc.date, sc.day_status, sc.day_note, sc.night_status, sc.night_note
       FROM game_members m
       JOIN users u ON u.id = m.user_id AND u.left_at IS NULL
       JOIN user_schedules sc ON sc.user_id = m.user_id AND sc.date BETWEEN ?2 AND ?3
       WHERE m.game_id = ?1
       ORDER BY sc.date`,
    )
    .bind(gameId, from, to)
    .all<{
      user_id: string
      date: string
      day_status: 'ok' | 'ng' | null
      day_note: string | null
      night_status: 'ok' | 'ng' | null
      night_note: string | null
    }>()
  const byUser = new Map<string, ScheduleEntry[]>()
  for (const row of results) {
    const list = byUser.get(row.user_id) ?? []
    list.push({
      date: row.date,
      dayStatus: row.day_status,
      dayNote: row.day_note,
      nightStatus: row.night_status,
      nightNote: row.night_note,
    })
    byUser.set(row.user_id, list)
  }
  return byUser
}

/**
 * メンバーが参加する、期間内の確定済みの回がある枠(別の卓、この卓も含む)。1回の問い合わせで、全メンバー分。
 * 限定の回の存在も、全員に見える(秘匿するのは卓の内容)。
 */
export async function listMemberLocks(
  db: D1Database,
  gameId: string,
  from: string,
  to: string,
): Promise<Map<string, AvailabilityLock[]>> {
  const { results } = await db
    .prepare(
      `SELECT cm.user_id, s.date, s.day_or_night AS period, g.id AS game_id, g.name AS game_name
       FROM game_members cm
       JOIN game_members pm ON pm.user_id = cm.user_id
       JOIN games g ON g.id = pm.game_id AND g.status = 'active'
       JOIN game_sessions s ON s.game_id = g.id AND s.date BETWEEN ?2 AND ?3
       WHERE cm.game_id = ?1
         AND (s.audience = 'all'
              OR EXISTS (SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = cm.user_id))
       ORDER BY s.date, s.day_or_night, g.name`,
    )
    .bind(gameId, from, to)
    .all<{ user_id: string; date: string; period: Period; game_id: string; game_name: string }>()
  const byUser = new Map<string, AvailabilityLock[]>()
  for (const row of results) {
    const list = byUser.get(row.user_id) ?? []
    list.push({ date: row.date, period: row.period, gameId: row.game_id, gameName: row.game_name })
    byUser.set(row.user_id, list)
  }
  return byUser
}
