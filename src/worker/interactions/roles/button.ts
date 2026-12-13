import { DiscordError } from '../../discord/types'
import { togglePanelRole } from '../../services/role-panel'
import type { InteractionContext } from '../context'
import { ephemeral } from '../responses'
import type { InteractionResponse } from '../types'

const CUSTOM_ID = /^rp:([^:]{1,64}):(\d{1,2})$/

const MSG = {
  invalid: 'このボタンは無効です',
  notAllowed: 'このロールは付与できません',
  failed: 'ロールを変更できませんでした。管理者に連絡してください',
}

/** ボタンの押下(4.2)。`custom_id` は `rp:{パネルID}:{position}`。直接応答する(「処理中」は挟まない)。 */
export async function runRoleButton(ctx: InteractionContext): Promise<InteractionResponse> {
  const { deps, interaction } = ctx
  const match = CUSTOM_ID.exec(interaction.data?.custom_id ?? '')
  const member = interaction.member
  if (!match || !member) return ephemeral(MSG.invalid)

  try {
    const result = await togglePanelRole(
      deps,
      { panelId: match[1]!, position: Number(match[2]) },
      { userId: member.user.id, roles: member.roles },
    )
    if (result.kind === 'invalid') return ephemeral(MSG.invalid)
    if (result.kind === 'not_allowed') return ephemeral(MSG.notAllowed)
    // ロールは `<@&ID>` で表示する(`allowed_mentions` で、メンションは飛ばさない)
    return ephemeral(`<@&${result.roleId}> を${result.kind === 'added' ? '付与' : '解除'}しました`)
  } catch (error) {
    if (error instanceof DiscordError) return ephemeral(MSG.failed)
    throw error
  }
}
