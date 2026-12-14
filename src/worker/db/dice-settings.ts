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
