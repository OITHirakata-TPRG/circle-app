// SQLは、`db/` にだけ書く。入力は必ずバインドする(IDの一覧は json_each)。

import type { DbUser, EligibleMember } from '../services/sync-plan'

export type UserRow = {
  id: string
  discord_id: string
  display_name: string
  avatar: string | null
  rank_level: number | null
  term: number | null
  is_admin: number
  left_at: number | null
}

const COLUMNS = 'id, discord_id, display_name, avatar, rank_level, term, is_admin, left_at'

export function toDbUser(row: UserRow): DbUser {
  return {
    id: row.id,
    discordId: row.discord_id,
    displayName: row.display_name,
    avatar: row.avatar,
    rankLevel: row.rank_level,
    term: row.term,
    isAdmin: row.is_admin === 1,
    leftAt: row.left_at,
  }
}

/** セッションの検証(全APIで実行)。主キーで引き、期限と `left_at` を確かめる。 */
export async function findUserBySession(
  db: D1Database,
  sessionId: string,
  now: number,
): Promise<DbUser | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.discord_id, u.display_name, u.avatar, u.rank_level, u.term, u.is_admin, u.left_at
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ?1 AND s.expires_at > ?2 AND u.left_at IS NULL`,
    )
    .bind(sessionId, now)
    .first<UserRow>()
  return row ? toDbUser(row) : null
}

export async function findUserByDiscordId(
  db: D1Database,
  discordId: string,
): Promise<DbUser | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM users WHERE discord_id = ?1`)
    .bind(discordId)
    .first<UserRow>()
  return row ? toDbUser(row) : null
}

/** 同期用: 全件(最大約100行) */
export async function listUsers(db: D1Database): Promise<DbUser[]> {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM users`).all<UserRow>()
  return results.map(toDbUser)
}

/** ユーザー選択用: 在籍中のみ、表示名順 */
export async function listActiveUsers(db: D1Database): Promise<DbUser[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM users WHERE left_at IS NULL ORDER BY display_name LIMIT 200`)
    .all<UserRow>()
  return results.map(toDbUser)
}

export type LoginWrite = {
  userId: string
  identityId: string
  member: EligibleMember
  /** 新しいセッションID(トークンのハッシュ) */
  sessionId: string
  /** Cookieに残っていた、古いセッションID */
  oldSessionId: string | null
  now: number
  expiresAt: number
}

/**
 * ログイン: ユーザーとログイン手段の作成・更新、古いセッションの削除、新しいセッションの作成を、
 * 1回の `db.batch()` で行う(途中で失敗すれば、全体が取り消される)。作成・既存のどちらでも、ユーザーIDを返す。
 */
export async function writeLogin(db: D1Database, write: LoginWrite): Promise<string> {
  const { member } = write
  const statements = [
    db
      .prepare(
        `INSERT INTO users (id, discord_id, display_name, avatar, rank_level, term, is_admin, left_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)
         ON CONFLICT(discord_id) DO UPDATE SET
           display_name = excluded.display_name, avatar = excluded.avatar,
           rank_level = excluded.rank_level, term = excluded.term,
           is_admin = excluded.is_admin, left_at = NULL`,
      )
      .bind(
        write.userId,
        member.discordId,
        member.displayName,
        member.avatar,
        member.rankLevel,
        member.term,
        member.isAdmin ? 1 : 0,
        write.now,
      ),
    db
      .prepare(
        `INSERT INTO auth_identities (id, user_id, provider, provider_key, secret_hash, created_at)
         SELECT ?1, id, 'discord', discord_id, NULL, ?2 FROM users WHERE discord_id = ?3
         ON CONFLICT(provider, provider_key) DO NOTHING`,
      )
      .bind(write.identityId, write.now, member.discordId),
    db.prepare(`DELETE FROM auth_sessions WHERE id = ?1`).bind(write.oldSessionId ?? ''),
    db
      .prepare(
        `INSERT INTO auth_sessions (id, user_id, created_at, expires_at)
         SELECT ?1, id, ?2, ?3 FROM users WHERE discord_id = ?4`,
      )
      .bind(write.sessionId, write.now, write.expiresAt, member.discordId),
    db.prepare(`SELECT id FROM users WHERE discord_id = ?1`).bind(member.discordId),
  ]
  const results = await db.batch<{ id: string }>(statements)
  const row = results[results.length - 1]?.results[0]
  if (!row) throw new Error('login write failed')
  return row.id
}

/** 資格を失った人1人: `left_at` を設定し、全セッションを削除する。 */
export async function markUserLeft(db: D1Database, userId: string, now: number): Promise<void> {
  await db.batch([
    db.prepare(`UPDATE users SET left_at = ?2 WHERE id = ?1 AND left_at IS NULL`).bind(userId, now),
    db.prepare(`DELETE FROM auth_sessions WHERE user_id = ?1`).bind(userId),
  ])
}

export type SyncWrite = {
  created: (EligibleMember & { id: string; identityId: string })[]
  /** 更新と復帰。復帰は `clearLeft` が true */
  changed: (EligibleMember & { id: string; clearLeft: boolean })[]
  leftIds: string[]
  now: number
}

/**
 * 同期の計画を実行する。変更がある行だけを、`json_each` を使って、まとめて書き込む。
 * 1回の `db.batch()` で行い、最大でも6文に収める。
 */
export async function writeSync(db: D1Database, write: SyncWrite): Promise<void> {
  const statements: D1PreparedStatement[] = []

  if (write.created.length > 0) {
    const rows = JSON.stringify(
      write.created.map((member) => ({ ...member, isAdmin: member.isAdmin ? 1 : 0 })),
    )
    statements.push(
      db
        .prepare(
          `INSERT INTO users (id, discord_id, display_name, avatar, rank_level, term, is_admin, left_at, created_at)
           SELECT json_extract(value, '$.id'), json_extract(value, '$.discordId'),
                  json_extract(value, '$.displayName'), json_extract(value, '$.avatar'),
                  json_extract(value, '$.rankLevel'), json_extract(value, '$.term'),
                  json_extract(value, '$.isAdmin'), NULL, ?2
           FROM json_each(?1) WHERE true`,
        )
        .bind(rows, write.now),
      db
        .prepare(
          `INSERT INTO auth_identities (id, user_id, provider, provider_key, secret_hash, created_at)
           SELECT json_extract(value, '$.identityId'), json_extract(value, '$.id'), 'discord',
                  json_extract(value, '$.discordId'), NULL, ?2
           FROM json_each(?1) WHERE true`,
        )
        .bind(rows, write.now),
    )
  }

  if (write.changed.length > 0) {
    const rows = JSON.stringify(
      write.changed.map((member) => ({
        ...member,
        isAdmin: member.isAdmin ? 1 : 0,
        clearLeft: member.clearLeft ? 1 : 0,
      })),
    )
    statements.push(
      db
        .prepare(
          `UPDATE users SET
             display_name = json_extract(j.value, '$.displayName'),
             avatar = json_extract(j.value, '$.avatar'),
             rank_level = json_extract(j.value, '$.rankLevel'),
             term = json_extract(j.value, '$.term'),
             is_admin = json_extract(j.value, '$.isAdmin'),
             left_at = CASE WHEN json_extract(j.value, '$.clearLeft') = 1 THEN NULL ELSE users.left_at END
           FROM json_each(?1) AS j
           WHERE users.id = json_extract(j.value, '$.id')`,
        )
        .bind(rows),
    )
  }

  if (write.leftIds.length > 0) {
    const ids = JSON.stringify(write.leftIds)
    statements.push(
      db
        .prepare(`UPDATE users SET left_at = ?2 WHERE id IN (SELECT value FROM json_each(?1))`)
        .bind(ids, write.now),
      db
        .prepare(`DELETE FROM auth_sessions WHERE user_id IN (SELECT value FROM json_each(?1))`)
        .bind(ids),
    )
  }

  if (statements.length > 0) await db.batch(statements)
}

export async function findUserById(db: D1Database, id: string): Promise<DbUser | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?1`)
    .bind(id)
    .first<UserRow>()
  return row ? toDbUser(row) : null
}

/** IDの一覧のうち、在籍中のユーザー(IDの一覧は、JSON配列を1つバインドする) */
export async function listActiveUsersByIds(db: D1Database, ids: string[]): Promise<DbUser[]> {
  if (ids.length === 0) return []
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM users
       WHERE left_at IS NULL AND id IN (SELECT value FROM json_each(?1)) ORDER BY display_name`,
    )
    .bind(JSON.stringify(ids))
    .all<UserRow>()
  return results.map(toDbUser)
}

/**
 * Botのコマンドを使った人の行を作る(Webにまだ行がない人、または `left_at` がある人)。
 * 期は、リクエストから分からないので、新しい行では `NULL`。既存の行の期は、変えない。
 */
export async function upsertBotUser(
  db: D1Database,
  write: { userId: string; identityId: string; member: EligibleMember; now: number },
): Promise<void> {
  const { member } = write
  await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, discord_id, display_name, avatar, rank_level, term, is_admin, left_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)
         ON CONFLICT(discord_id) DO UPDATE SET
           display_name = excluded.display_name, avatar = excluded.avatar,
           rank_level = excluded.rank_level, is_admin = excluded.is_admin, left_at = NULL`,
      )
      .bind(
        write.userId,
        member.discordId,
        member.displayName,
        member.avatar,
        member.rankLevel,
        member.term,
        member.isAdmin ? 1 : 0,
        write.now,
      ),
    db
      .prepare(
        `INSERT INTO auth_identities (id, user_id, provider, provider_key, secret_hash, created_at)
         SELECT ?1, id, 'discord', discord_id, NULL, ?2 FROM users WHERE discord_id = ?3
         ON CONFLICT(provider, provider_key) DO NOTHING`,
      )
      .bind(write.identityId, write.now, member.discordId),
  ])
}
