export async function deleteSession(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare(`DELETE FROM auth_sessions WHERE id = ?1`).bind(sessionId).run()
}

/** 強制ログアウト: そのユーザーの全セッションを削除する。 */
export async function deleteUserSessions(db: D1Database, userId: string): Promise<void> {
  await db.prepare(`DELETE FROM auth_sessions WHERE user_id = ?1`).bind(userId).run()
}

/** 開発用ログインなど: 既存のユーザーに、セッションを作る。 */
export async function insertSession(
  db: D1Database,
  session: { id: string; userId: string; now: number; expiresAt: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO auth_sessions (id, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)`,
    )
    .bind(session.id, session.userId, session.now, session.expiresAt)
    .run()
}
