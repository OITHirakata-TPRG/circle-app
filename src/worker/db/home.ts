import type { HomeGame } from '../../shared/types'

/**
 * ホーム: 自分が参加している進行中の卓を、すべて、直近の開催順に。予定のない卓は、最後(次回: 未定)。
 * 限定の回は、自分が参加するものだけが対象。
 * @param today 今日(JST)の日付
 */
export async function listMyGamesWithNext(
  db: D1Database,
  userId: string,
  today: string,
): Promise<HomeGame[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.name, ns.id AS session_id, ns.start_at, ns.day_or_night AS period
       FROM games g
       JOIN game_members m ON m.game_id = g.id AND m.user_id = ?2
       LEFT JOIN game_sessions ns ON ns.id = (
         SELECT s.id FROM game_sessions s
         WHERE s.game_id = g.id AND s.date >= ?1
           AND (s.audience = 'all'
                OR EXISTS (SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = ?2))
         ORDER BY s.start_at LIMIT 1)
       WHERE g.status = 'active'
       ORDER BY ns.start_at IS NULL, ns.start_at, g.name`,
    )
    .bind(today, userId)
    .all<{
      id: string
      name: string
      session_id: string | null
      start_at: number | null
      period: 'day' | 'night' | null
    }>()
  return results.map((row) => ({
    id: row.id,
    name: row.name,
    next:
      row.session_id && row.start_at !== null && row.period
        ? { sessionId: row.session_id, startAt: row.start_at, period: row.period }
        : null,
  }))
}
