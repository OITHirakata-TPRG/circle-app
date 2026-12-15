// ロール付与パネル(docs/05-bots.md の4章、docs/06-internals.md の9.3)。

import type {
  PanelRole,
  RolePanelDetail,
  RolePanelInput,
  RolePanelListItem,
} from '../../shared/types'
import {
  deletePanelRow,
  findPanel,
  findPanelItemRole,
  insertPanel,
  listPanels,
  setPanelMessageId,
  updatePanel,
} from '../db/role-panels'
import { DiscordError, type PanelMessage } from '../discord/types'
import type { AppConfig } from '../env'
import { errors } from '../lib/errors'
import { newId } from '../lib/ids'
import { recordWebAudit } from './audit'
import type { Deps } from './deps'
import type { DbUser } from './sync-plan'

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

// ---- 管理画面(docs/04-api.md の7.6) ----

const MAX_ITEMS = 25
const MAX_LABEL = 80

/** `GET /api/circle/discord/roles`、および保存時の検証に使う: パネルで選べるロール。 */
export async function listAssignableRoles(deps: Deps): Promise<PanelRole[]> {
  const { discord, config } = deps
  const [roles, bot] = await Promise.all([
    discord.listRoles(),
    config.appIdRoles ? discord.getMember(config.appIdRoles) : Promise.resolve(null),
  ])
  // ロール付与Botの、最上位のロールの位置。Botより上のロールは、付与できない(Discordの仕様)
  const positionOf = new Map(roles.map((role) => [role.id, role.position]))
  const botTop = bot
    ? Math.max(...bot.roles.map((id) => positionOf.get(id) ?? -1), -1)
    : Number.POSITIVE_INFINITY
  return roles
    .filter(
      (role) =>
        role.id !== config.guildId && // @everyone
        !role.managed &&
        isAssignableRole(config, role.id) &&
        role.position < botTop,
    )
    .sort((a, b) => b.position - a.position)
    .map((role) => ({ id: role.id, name: role.name, color: role.color }))
}

function validateInput(input: RolePanelInput): void {
  if (input.items.length > MAX_ITEMS) throw errors.validation('ボタンは、25個までです')
  const seen = new Set<string>()
  for (const item of input.items) {
    // 文字か絵文字の、少なくとも一方が必要(Discordの仕様)
    if (!item.label && !item.emojiName)
      throw errors.validation('ボタンには、文字か絵文字が必要です')
    if (item.label && [...item.label].length > MAX_LABEL)
      throw errors.validation('ボタンの文字は、80文字までです')
    if (seen.has(item.roleId)) throw errors.validation('同じロールを、複数のボタンに使えません')
    seen.add(item.roleId)
  }
}

/** 保存時の検証: 入力の形と、ロールが使えるものか(画面の絞り込みだけに頼らない)。 */
async function assertInput(deps: Deps, input: RolePanelInput): Promise<void> {
  validateInput(input)
  if (input.items.length === 0) return
  const allowed = new Set((await listAssignableRoles(deps)).map((role) => role.id))
  if (input.items.some((item) => !allowed.has(item.roleId))) throw errors.roleNotAllowed()
}

type Admin = Pick<DbUser, 'id' | 'displayName'>

const audit = (deps: Deps, admin: Admin, action: string, panelId: string, detail?: object) =>
  recordWebAudit(deps, admin, {
    action,
    targetType: 'role_panel',
    targetId: panelId,
    detail: detail as Record<string, unknown> | undefined,
    byAdmin: true,
  })

export async function getPanels(deps: Deps): Promise<{ items: RolePanelListItem[] }> {
  return { items: await listPanels(deps.db) }
}

export async function getPanel(deps: Deps, id: string): Promise<RolePanelDetail> {
  const panel = await findPanel(deps.db, id)
  if (!panel) throw errors.notFound()
  return panel
}

export async function createPanel(
  deps: Deps,
  admin: Admin,
  input: RolePanelInput,
): Promise<RolePanelDetail> {
  await assertInput(deps, input)
  const id = newId()
  await insertPanel(deps.db, id, input, deps.now)
  await audit(deps, admin, 'rolepanel.create', id, { items: input.items.length })
  return getPanel(deps, id)
}

export async function editPanel(
  deps: Deps,
  admin: Admin,
  id: string,
  input: RolePanelInput,
): Promise<RolePanelDetail> {
  const current = await getPanel(deps, id)
  await assertInput(deps, input)
  // 送信先のチャンネルが変わったら、前のメッセージは編集できないので、次の送信で、新しく投稿する
  const messageId = input.channelId === current.channelId ? current.messageId : null
  await updatePanel(deps.db, id, input, messageId, deps.now)
  await audit(deps, admin, 'rolepanel.update', id, { items: input.items.length })
  return getPanel(deps, id)
}

function panelMessage(panel: RolePanelDetail): PanelMessage {
  const rows: unknown[][] = []
  panel.items.forEach((item, position) => {
    const button: Record<string, unknown> = {
      type: 2,
      style: 2, // secondary(グレー)
      custom_id: `rp:${panel.id}:${position}`,
    }
    if (item.label) button.label = item.label
    if (item.emojiName) {
      button.emoji = item.emojiId
        ? { id: item.emojiId, name: item.emojiName, animated: item.emojiAnimated }
        : { name: item.emojiName }
    }
    const row = Math.floor(position / 5)
    ;(rows[row] ??= []).push(button)
  })
  return {
    content: panel.content,
    components: rows.map((components) => ({ type: 1, components })),
  }
}

/** Discordへ送る。メッセージIDが未保存なら新規に投稿して保存し、あれば、そのメッセージを編集する。 */
export async function sendPanel(deps: Deps, admin: Admin, id: string): Promise<RolePanelDetail> {
  const panel = await getPanel(deps, id)
  const message = panelMessage(panel)
  try {
    if (panel.messageId) {
      await deps.roles.editPanel(panel.channelId, panel.messageId, message)
    } else {
      const messageId = await deps.roles.postPanel(panel.channelId, message)
      await setPanelMessageId(deps.db, id, messageId, deps.now)
    }
  } catch (error) {
    if (error instanceof DiscordError) throw errors.discordWithReason(error.reason)
    throw error
  }
  await audit(deps, admin, 'rolepanel.send', id, { edited: panel.messageId !== null })
  return getPanel(deps, id)
}

/** 削除。既定でDiscordのメッセージも削除する。失敗しても、DBの行は削除し、結果を返す。 */
export async function removePanel(
  deps: Deps,
  admin: Admin,
  id: string,
  deleteMessage: boolean,
): Promise<{ messageDeleted: boolean | null }> {
  const panel = await getPanel(deps, id)
  let messageDeleted: boolean | null = null
  if (deleteMessage && panel.messageId) {
    try {
      await deps.roles.deletePanel(panel.channelId, panel.messageId)
      messageDeleted = true
    } catch (error) {
      if (!(error instanceof DiscordError)) throw error
      messageDeleted = false
    }
  }
  await deletePanelRow(deps.db, id)
  await audit(deps, admin, 'rolepanel.delete', id, { messageDeleted })
  return { messageDeleted }
}
