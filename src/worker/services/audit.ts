import { insertAuditLog } from '../db/audit'
import { newId } from '../lib/ids'
import type { Deps } from './deps'
import type { DbUser } from './sync-plan'

export type AuditInput = {
  action: string
  targetType: 'game' | 'session' | 'user' | 'system' | 'role_panel'
  targetId: string
  /** 変更点の要約(短く。秘密情報は入れない) */
  detail?: Record<string, unknown>
  byAdmin: boolean
}

/** Webの操作を、操作ログ(`audit_logs`)に記録する(docs/04-api.md の9章)。 */
export async function recordWebAudit(
  deps: Deps,
  actor: Pick<DbUser, 'id' | 'displayName'>,
  input: AuditInput,
): Promise<void> {
  await insertAuditLog(deps.db, {
    id: newId(),
    actorId: actor.id,
    actorName: actor.displayName,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    detail: input.detail ? JSON.stringify(input.detail) : null,
    byAdmin: input.byAdmin,
    source: deps.source ?? 'web',
    createdAt: deps.now,
  })
}
