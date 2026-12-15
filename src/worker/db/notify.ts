// 当日(前日)の通知の対象と、結果の記録。SQLは、ここだけ。

/** 1回の実行で処理する上限(外部リクエスト50回・D1クエリ50回の制限のため。docs/06-internals.md の8.1) */
export const DUE_LIMIT = 20
/** 試行の上限。3回失敗したら、止める */
export const MAX_ATTEMPTS = 3

export type DueSession = {
  id: string
  gameId: string
  gameName: string
  channelId: string
  startAt: number
}

type DueRecord = {
  id: string
  game_id: string
  game_name: string
  channel_id: string
  start_at: number
}

const toDue = (row: DueRecord): DueSession => ({
  id: row.id,
  gameId: row.game_id,
  gameName: row.game_name,
  channelId: row.channel_id,
  startAt: row.start_at,
})

/** 送る対象(通知先が未設定、終了した卓、開始を過ぎた回、試行が上限に達した回は、対象外)。 */
export async function listDueSessions(db: D1Database, now: number): Promise<DueSession[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.game_id, g.name AS game_name, g.notify_channel_id AS channel_id, s.start_at
       FROM game_sessions s JOIN games g ON g.id = s.game_id
       WHERE s.notified_at IS NULL AND s.notify_at IS NOT NULL
         AND s.notify_at <= ?1 AND s.start_at > ?1
         AND s.notify_attempts < ?2
         AND g.status = 'active' AND g.notify_channel_id IS NOT NULL
       ORDER BY s.notify_at
       LIMIT ?3`,
    )
    .bind(now, MAX_ATTEMPTS, DUE_LIMIT)
    .all<DueRecord>()
  return results.map(toDue)
}

/** 手動の再送のための、1件の取得(通知日時や試行回数は、見ない) */
export async function findSessionForNotify(
  db: D1Database,
  sessionId: string,
): Promise<
  (DueSession & { notifyAt: number | null; audience: 'all' | 'selected'; channelId: string }) | null
> {
  const row = await db
    .prepare(
      `SELECT s.id, s.game_id, g.name AS game_name, COALESCE(g.notify_channel_id, '') AS channel_id,
              s.start_at, s.notify_at, s.audience
       FROM game_sessions s JOIN games g ON g.id = s.game_id
       WHERE s.id = ?1`,
    )
    .bind(sessionId)
    .first<DueRecord & { notify_at: number | null; audience: 'all' | 'selected' }>()
  return row ? { ...toDue(row), notifyAt: row.notify_at, audience: row.audience } : null
}

/** 送れた: 送信済みにし、試行を数え、エラーを空にする。 */
export async function recordNotifySent(
  db: D1Database,
  sessionId: string,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `UPDATE game_sessions
       SET notified_at = ?2, notify_attempts = notify_attempts + 1, notify_error = NULL
       WHERE id = ?1`,
    )
    .bind(sessionId, now)
    .run()
}

/** 失敗した: 試行を数え、理由を残す。数えた後の試行回数を返す(行がなければ 0)。 */
export async function recordNotifyFailed(
  db: D1Database,
  sessionId: string,
  reason: string,
): Promise<number> {
  const row = await db
    .prepare(
      `UPDATE game_sessions
       SET notify_attempts = notify_attempts + 1, notify_error = ?2
       WHERE id = ?1 AND notify_at IS NOT NULL
       RETURNING notify_attempts`,
    )
    .bind(sessionId, reason)
    .first<{ notify_attempts: number }>()
  return row?.notify_attempts ?? 0
}

/** 失敗した通知を、一覧から外す(当日通知なしにする)。対象の失敗が見つかれば true。 */
export async function dismissNotify(db: D1Database, sessionId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `UPDATE game_sessions SET notify_at = NULL, notify_error = NULL, notify_attempts = 0
       WHERE id = ?1 AND notified_at IS NULL AND notify_at IS NOT NULL
       RETURNING id`,
    )
    .bind(sessionId)
    .first()
  return row !== null
}
