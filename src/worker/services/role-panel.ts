// ロール付与パネル(docs/05-bots.md の4章、docs/06-internals.md の9.3)。

import { findPanelItemRole } from '../db/role-panels'
import type { AppConfig } from '../env'
import type { Deps } from './deps'

/**
 * パネルの対象にできるロールか。管理者ロールと、上位の階級ロール(階級の下位2つを除く)は、対象にできない。
 * 下位2つの階級ロールと、期のロールを含め、それ以外は、すべて対象にできる(D-64)。
 */
export function isAssignableRole(
  config: Pick<AppConfig, 'adminRoleId' | 'rankRoleMap'>,
  roleId: string,
): boolean {
  if (roleId === config.adminRoleId) return false
  const level = config.rankRoleMap[roleId]
  if (level === undefined) return true
  const lowest = [...new Set(Object.values(config.rankRoleMap))].sort((a, b) => a - b).slice(0, 2)
  return lowest.includes(level)
}

export type ToggleResult =
  | { kind: 'invalid' }
  | { kind: 'not_allowed' }
  | { kind: 'added'; roleId: string }
  | { kind: 'removed'; roleId: string }

const REASON = 'ロール付与パネル'

/**
 * ボタンが押されたときの処理。持っていれば解除、なければ付与する。
 * 持っているかは、リクエストの `member.roles` で判定する(Discord APIは呼ばない)。
 * Discordの失敗は、例外(`DiscordError`)のまま投げる。
 */
export async function togglePanelRole(
  deps: Deps,
  button: { panelId: string; position: number },
  member: { userId: string; roles: string[] },
): Promise<ToggleResult> {
  const roleId = await findPanelItemRole(deps.db, button.panelId, button.position)
  if (!roleId) return { kind: 'invalid' }
  if (!isAssignableRole(deps.config, roleId)) return { kind: 'not_allowed' }
  if (member.roles.includes(roleId)) {
    await deps.roles.removeRole(member.userId, roleId, REASON)
    return { kind: 'removed', roleId }
  }
  await deps.roles.addRole(member.userId, roleId, REASON)
  return { kind: 'added', roleId }
}
