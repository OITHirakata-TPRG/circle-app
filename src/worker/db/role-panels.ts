// ロール付与パネル(`role_panels`、`role_panel_items`)。SQLは、ここだけ。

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
