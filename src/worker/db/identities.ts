// ID/Passのログイン手段(`auth_identities` の `provider = 'password'`)。SQLは、ここだけ。

export type PasswordIdentity = {
  userId: string
  discordId: string
  secretHash: string
}

/** ログインIDから引く。なければ null。 */
export async function findPasswordIdentity(
  db: D1Database,
  loginId: string,
): Promise<PasswordIdentity | null> {
  const row = await db
    .prepare(
      `SELECT i.user_id, i.secret_hash, u.discord_id
       FROM auth_identities i JOIN users u ON u.id = i.user_id
       WHERE i.provider = 'password' AND i.provider_key = ?1`,
    )
    .bind(loginId)
    .first<{ user_id: string; secret_hash: string | null; discord_id: string }>()
  if (!row || !row.secret_hash) return null
  return { userId: row.user_id, discordId: row.discord_id, secretHash: row.secret_hash }
}

/** そのユーザーの、ログインID。未設定なら null。 */
export async function findLoginIdOf(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT provider_key FROM auth_identities WHERE user_id = ?1 AND provider = 'password'`,
    )
    .bind(userId)
    .first<{ provider_key: string }>()
  return row?.provider_key ?? null
}

/** 設定・変更。他のユーザーが使っているIDなら、false(何も書かない)。 */
export async function upsertPasswordIdentity(
  db: D1Database,
  write: { id: string; userId: string; loginId: string; secretHash: string; now: number },
): Promise<boolean> {
  const taken = await db
    .prepare(
      `SELECT user_id FROM auth_identities WHERE provider = 'password' AND provider_key = ?1`,
    )
    .bind(write.loginId)
    .first<{ user_id: string }>()
  if (taken && taken.user_id !== write.userId) return false
  try {
    await db
      .prepare(
        `INSERT INTO auth_identities (id, user_id, provider, provider_key, secret_hash, created_at)
         VALUES (?1, ?2, 'password', ?3, ?4, ?5)
         ON CONFLICT(user_id, provider) DO UPDATE SET
           provider_key = excluded.provider_key, secret_hash = excluded.secret_hash`,
      )
      .bind(write.id, write.userId, write.loginId, write.secretHash, write.now)
      .run()
  } catch {
    // 確認から書き込みまでの間に、同じIDを取られたとき(UNIQUE違反)
    return false
  }
  return true
}

export async function deletePasswordIdentity(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `DELETE FROM auth_identities WHERE user_id = ?1 AND provider = 'password' RETURNING id`,
    )
    .bind(userId)
    .first()
  return row !== null
}
