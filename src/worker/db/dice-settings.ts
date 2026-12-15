// ダイスBotの設定(`dice_user_settings`)。ユーザー行を持たない人の設定もあるので、`discord_id` をキーにする。SQLは、ここだけ。

export async function findDiceSystemId(db: D1Database, discordId: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT game_system FROM dice_user_settings WHERE discord_id = ?1`)
    .bind(discordId)
    .first<{ game_system: string }>()
  return row?.game_system ?? null
}

export async function saveDiceSystemId(
  db: D1Database,
  discordId: string,
  systemId: string,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO dice_user_settings (discord_id, game_system, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(discord_id) DO UPDATE SET game_system = excluded.game_system, updated_at = excluded.updated_at`,
    )
    .bind(discordId, systemId, now)
    .run()
}

/**
 * サーバーのメンバーでなくなった人の設定を、まとめて削除する(同期のCronだけが呼ぶ)。
 * メンバーの一覧は `json_each` で渡す。一覧が空のときは、全員分を消す事故を防ぐため、何もしない。
 * @returns 削除した行数
 */
export async function deleteDiceSettingsOfNonMembers(
  db: D1Database,
  memberDiscordIds: string[],
): Promise<number> {
  if (memberDiscordIds.length === 0) return 0
  const result = await db
    .prepare(
      `DELETE FROM dice_user_settings
       WHERE discord_id NOT IN (SELECT value FROM json_each(?1)) RETURNING discord_id`,
    )
    .bind(JSON.stringify(memberDiscordIds))
    .all()
  return result.results.length
}
