// ロール付与パネル(`role_panels`、`role_panel_items`)。SQLは、ここだけ。

import type {
  RolePanelDetail,
  RolePanelInput,
  RolePanelItem,
  RolePanelListItem,
} from '../../shared/types'

/** ボタン(`custom_id` の、パネルIDと位置)に対応するロール。なければ null(パネルや項目が削除・変更された)。 */
export async function findPanelItemRole(
  db: D1Database,
  panelId: string,
  position: number,
): Promise<string | null> {
  const row = await db
    .prepare(`SELECT role_id FROM role_panel_items WHERE panel_id = ?1 AND position = ?2`)
    .bind(panelId, position)
    .first<{ role_id: string }>()
  return row?.role_id ?? null
}

type PanelRow = {
  id: string
  channel_id: string
  message_id: string | null
  content: string
}

type ItemRow = {
  role_id: string
  label: string | null
  emoji_name: string | null
  emoji_id: string | null
  emoji_animated: number
}

const toItem = (row: ItemRow): RolePanelItem => ({
  roleId: row.role_id,
  label: row.label,
  emojiName: row.emoji_name,
  emojiId: row.emoji_id,
  emojiAnimated: row.emoji_animated === 1,
})

/** パネルの一覧(新しい順)。 */
export async function listPanels(db: D1Database): Promise<RolePanelListItem[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.channel_id, p.message_id, p.content,
              (SELECT COUNT(*) FROM role_panel_items i WHERE i.panel_id = p.id) AS item_count
       FROM role_panels p ORDER BY p.created_at DESC LIMIT 100`,
    )
    .all<PanelRow & { item_count: number }>()
  return results.map((row) => ({
    id: row.id,
    channelId: row.channel_id,
    messageId: row.message_id,
    content: row.content,
    itemCount: row.item_count,
  }))
}

/** パネルとボタン(`position` の順)。なければ null。 */
export async function findPanel(db: D1Database, id: string): Promise<RolePanelDetail | null> {
  const [panel, items] = await db.batch<PanelRow | ItemRow>([
    db
      .prepare(`SELECT id, channel_id, message_id, content FROM role_panels WHERE id = ?1`)
      .bind(id),
    db
      .prepare(
        `SELECT role_id, label, emoji_name, emoji_id, emoji_animated
         FROM role_panel_items WHERE panel_id = ?1 ORDER BY position`,
      )
      .bind(id),
  ])
  const row = panel?.results[0] as PanelRow | undefined
  if (!row) return null
  return {
    id: row.id,
    channelId: row.channel_id,
    messageId: row.message_id,
    content: row.content,
    items: ((items?.results ?? []) as ItemRow[]).map(toItem),
  }
}

function itemStatements(db: D1Database, panelId: string, items: RolePanelItem[]) {
  return items.map((item, position) =>
    db
      .prepare(
        `INSERT INTO role_panel_items (panel_id, role_id, label, emoji_name, emoji_id, emoji_animated, position)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(
        panelId,
        item.roleId,
        item.label,
        item.emojiName,
        item.emojiId,
        item.emojiAnimated ? 1 : 0,
        position,
      ),
  )
}

/** 作成(パネル1 + ボタン最大25 = 最大26文を、1回のバッチで)。 */
export async function insertPanel(
  db: D1Database,
  id: string,
  input: RolePanelInput,
  now: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO role_panels (id, channel_id, message_id, content, created_at, updated_at)
         VALUES (?1, ?2, NULL, ?3, ?4, ?4)`,
      )
      .bind(id, input.channelId, input.content, now),
    ...itemStatements(db, id, input.items),
  ])
}

/** 編集(ボタンは、全部を入れ替える)。`messageId` は、送信先のチャンネルが変わったときだけ、呼び出し側が null にする。 */
export async function updatePanel(
  db: D1Database,
  id: string,
  input: RolePanelInput,
  messageId: string | null,
  now: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE role_panels SET channel_id = ?2, content = ?3, message_id = ?4, updated_at = ?5
         WHERE id = ?1`,
      )
      .bind(id, input.channelId, input.content, messageId, now),
    db.prepare(`DELETE FROM role_panel_items WHERE panel_id = ?1`).bind(id),
    ...itemStatements(db, id, input.items),
  ])
}

export async function setPanelMessageId(
  db: D1Database,
  id: string,
  messageId: string,
  now: number,
): Promise<void> {
  await db
    .prepare(`UPDATE role_panels SET message_id = ?2, updated_at = ?3 WHERE id = ?1`)
    .bind(id, messageId, now)
    .run()
}

/** 削除(ボタンは、CASCADEで消える)。 */
export async function deletePanelRow(db: D1Database, id: string): Promise<void> {
  await db.prepare(`DELETE FROM role_panels WHERE id = ?1`).bind(id).run()
}
