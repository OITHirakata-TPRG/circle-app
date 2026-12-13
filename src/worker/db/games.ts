// 卓(`games`)とメンバー(`game_members`)。SQLは、ここだけ。

import type { GameStatus, NextSession, Period } from '../../shared/types'
import type { DbUser } from '../services/sync-plan'

export type GameRow = {
  id: string
  name: string
  status: GameStatus
  gmUserId: string | null
  notifyChannelId: string | null
  endedAt: number | null
  createdAt: number
}

type GameRecord = {
  id: string
  name: string
  status: GameStatus
  gm_user_id: string | null
  notify_channel_id: string | null
  ended_at: number | null
  created_at: number
}

const toGame = (row: GameRecord): GameRow => ({
  id: row.id,
  name: row.name,
  status: row.status,
  gmUserId: row.gm_user_id,
  notifyChannelId: row.notify_channel_id,
  endedAt: row.ended_at,
  createdAt: row.created_at,
})

export async function findGame(db: D1Database, id: string): Promise<GameRow | null> {
  const row = await db
    .prepare(
      `SELECT id, name, status, gm_user_id, notify_channel_id, ended_at, created_at FROM games WHERE id = ?1`,
    )
    .bind(id)
    .first<GameRecord>()
  return row ? toGame(row) : null
}

export type GameListRow = {
  game: GameRow
  memberCount: number
  next: NextSession | null
}

type ListRecord = GameRecord & {
  member_count: number
  session_id: string | null
  start_at: number | null
  period: Period | null
}

/**
 * 卓の一覧。`mineOf` を渡すと、その人が参加する卓だけ。`next` は、`viewerId` が見られる、次の回
 * (限定の回は、自分が参加するものだけ)。GM不在の卓も含める。
 */
export async function listGames(
  db: D1Database,
  options: { status: GameStatus; mineOf: string | null; viewerId: string; today: string },
): Promise<GameListRow[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.name, g.status, g.gm_user_id, g.notify_channel_id, g.ended_at, g.created_at,
         (SELECT COUNT(*) FROM game_members m WHERE m.game_id = g.id) AS member_count,
         ns.id AS session_id, ns.start_at, ns.day_or_night AS period
       FROM games g
       LEFT JOIN game_sessions ns ON ns.id = (
         SELECT s.id FROM game_sessions s
         WHERE s.game_id = g.id AND s.date >= ?1
           AND (s.audience = 'all'
                OR EXISTS (SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = ?2))
         ORDER BY s.start_at LIMIT 1)
       WHERE g.status = ?3
         AND (?4 IS NULL OR EXISTS (SELECT 1 FROM game_members mm WHERE mm.game_id = g.id AND mm.user_id = ?4))
       ORDER BY ns.start_at IS NULL, ns.start_at, g.name
       LIMIT 200`,
    )
    .bind(options.today, options.viewerId, options.status, options.mineOf)
    .all<ListRecord>()
  return results.map((row) => ({
    game: toGame(row),
    memberCount: row.member_count,
    next:
      row.session_id && row.start_at !== null && row.period
        ? { sessionId: row.session_id, startAt: row.start_at, period: row.period }
        : null,
  }))
}

/** 卓の作成。メンバー(GMを含む)も、同じ操作で保存する。メンバーのIDは、JSON配列を1つバインドする。 */
export async function insertGame(
  db: D1Database,
  game: {
    id: string
    name: string
    gmUserId: string
    notifyChannelId: string | null
    createdAt: number
  },
  memberIds: string[],
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO games (id, name, gm_user_id, status, notify_channel_id, created_at)
         VALUES (?1, ?2, ?3, 'active', ?4, ?5)`,
      )
      .bind(game.id, game.name, game.gmUserId, game.notifyChannelId, game.createdAt),
    db
      .prepare(
        `INSERT INTO game_members (game_id, user_id)
         SELECT ?1, value FROM json_each(?2)`,
      )
      .bind(game.id, JSON.stringify(memberIds)),
  ])
}

export type GamePatch = {
  name?: string
  status?: GameStatus
  endedAt?: number | null
  notifyChannelId?: string | null
  gmUserId?: string
}

/** 変更する項目だけを更新する。GMを変えたら、新しいGMを、メンバーにも加える(以前のGMは、残る)。 */
export async function updateGame(db: D1Database, id: string, patch: GamePatch): Promise<void> {
  const sets: string[] = []
  const values: unknown[] = []
  // 列名は、ここで固定した文字列だけ(入力は、値としてバインドする)
  const add = (column: string, value: unknown) => {
    values.push(value)
    sets.push(`${column} = ?${values.length + 1}`)
  }
  if (patch.name !== undefined) add('name', patch.name)
  if (patch.status !== undefined) add('status', patch.status)
  if (patch.endedAt !== undefined) add('ended_at', patch.endedAt)
  if (patch.notifyChannelId !== undefined) add('notify_channel_id', patch.notifyChannelId)
  if (patch.gmUserId !== undefined) add('gm_user_id', patch.gmUserId)
  if (sets.length === 0) return

  const statements = [
    db.prepare(`UPDATE games SET ${sets.join(', ')} WHERE id = ?1`).bind(id, ...values),
  ]
  if (patch.gmUserId !== undefined) {
    statements.unshift(
      db
        .prepare(`INSERT OR IGNORE INTO game_members (game_id, user_id) VALUES (?1, ?2)`)
        .bind(id, patch.gmUserId),
    )
  }
  await db.batch(statements)
}

/** メンバーを、まるごと置き換える。外れた人は、限定の回の参加者からも、外部キーで自動で外れる。 */
export async function replaceMembers(
  db: D1Database,
  gameId: string,
  userIds: string[],
): Promise<void> {
  const json = JSON.stringify(userIds)
  await db.batch([
    db
      .prepare(
        `DELETE FROM game_members
         WHERE game_id = ?1 AND user_id NOT IN (SELECT value FROM json_each(?2))`,
      )
      .bind(gameId, json),
    db
      .prepare(
        `INSERT OR IGNORE INTO game_members (game_id, user_id)
         SELECT ?1, value FROM json_each(?2)`,
      )
      .bind(gameId, json),
  ])
}

export async function countMembers(db: D1Database, gameId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM game_members WHERE game_id = ?1`)
    .bind(gameId)
    .first<{ n: number }>()
  return row?.n ?? 0
}

type MemberRecord = {
  id: string
  discord_id: string
  display_name: string
  avatar: string | null
  rank_level: number | null
  term: number | null
  is_admin: number
  left_at: number | null
}

export type LinkedGame = { channelId: string; id: string; name: string; status: GameStatus }

/** 通知先のスレッドを使っている卓(参考の表示用)。複数の卓が、同じスレッドを共有できる。 */
export async function listGamesByNotifyChannels(
  db: D1Database,
  channelIds: string[],
): Promise<LinkedGame[]> {
  if (channelIds.length === 0) return []
  const { results } = await db
    .prepare(
      `SELECT notify_channel_id AS channel_id, id, name, status FROM games
       WHERE notify_channel_id IN (SELECT value FROM json_each(?1))
       ORDER BY name LIMIT 500`,
    )
    .bind(JSON.stringify(channelIds))
    .all<{ channel_id: string; id: string; name: string; status: GameStatus }>()
  return results.map((row) => ({
    channelId: row.channel_id,
    id: row.id,
    name: row.name,
    status: row.status,
  }))
}

export const toMember = (row: MemberRecord): DbUser => ({
  id: row.id,
  discordId: row.discord_id,
  displayName: row.display_name,
  avatar: row.avatar,
  rankLevel: row.rank_level,
  term: row.term,
  isAdmin: row.is_admin === 1,
  leftAt: row.left_at,
})

/** 卓のメンバー(在籍中のみ。表示名順) */
export async function listMembers(db: D1Database, gameId: string): Promise<DbUser[]> {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.discord_id, u.display_name, u.avatar, u.rank_level, u.term, u.is_admin, u.left_at
       FROM game_members m JOIN users u ON u.id = m.user_id
       WHERE m.game_id = ?1 AND u.left_at IS NULL ORDER BY u.display_name`,
    )
    .bind(gameId)
    .all<MemberRecord>()
  return results.map(toMember)
}

/** 回・メンバーも、外部キー(CASCADE)で一緒に削除される。 */
export async function deleteGame(db: D1Database, id: string): Promise<void> {
  await db.prepare(`DELETE FROM games WHERE id = ?1`).bind(id).run()
}

/** そのスレッドを通知先にしている、進行中の卓(Botのコマンドで、卓を特定する)。 */
export async function listActiveGamesByChannel(
  db: D1Database,
  channelId: string,
): Promise<GameRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, status, gm_user_id, notify_channel_id, ended_at, created_at FROM games
       WHERE notify_channel_id = ?1 AND status = 'active' ORDER BY name LIMIT 100`,
    )
    .bind(channelId)
    .all<GameRecord>()
  return results.map(toGame)
}
