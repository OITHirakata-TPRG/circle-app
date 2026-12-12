export type AuditEntry = {
  id: string
  actorId: string
  actorName: string
  action: string
  targetType: string
  targetId: string
  /** 変更点の要約(短いJSON文字列。数百バイト以内) */
  detail: string | null
  byAdmin: boolean
  source: 'web' | 'discord' | 'cron'
  createdAt: number
}

export async function insertAuditLog(db: D1Database, entry: AuditEntry): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, detail, by_admin, source, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
    .bind(
      entry.id,
      entry.actorId,
      entry.actorName,
      entry.action,
      entry.targetType,
      entry.targetId,
      entry.detail,
      entry.byAdmin ? 1 : 0,
      entry.source,
      entry.createdAt,
    )
    .run()
}

/** 手動同期のクールダウン用: 最後の `members.sync`(Web)の時刻。なければ null */
export async function findLastManualSyncAt(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare(
      `SELECT created_at FROM audit_logs WHERE action = 'members.sync' AND source = 'web'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .first<{ created_at: number }>()
  return row?.created_at ?? null
}
