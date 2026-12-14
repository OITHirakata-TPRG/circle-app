import { resolveActor } from '../../../services/bot-actor'
import { pickGame } from '../../../services/bot-games'
import { patchGame } from '../../../services/games'
import { stringOption, type InteractionContext } from '../../context'
import { MSG } from '../../messages'
import { BotMessage } from '../../types'

/** `/end-table`(3.5): 卓を終了にする。スレッドへの告知は、行わない。 */
export async function runEndTable(ctx: InteractionContext): Promise<string> {
  const { deps, interaction } = ctx
  const actor = await resolveActor(deps, interaction.member)
  if (!actor) throw new BotMessage(MSG.forbidden)

  const picked = await pickGame(
    deps,
    actor,
    interaction.channel_id,
    stringOption(interaction, 'table'),
  )
  if (picked.kind === 'outside') throw new BotMessage(MSG.outside)
  if (picked.kind === 'none') throw new BotMessage(MSG.noneForEnd)
  if (picked.kind === 'need_table') throw new BotMessage(MSG.needTable)

  await patchGame(deps, actor, picked.game.id, { status: 'ended' })
  return `卓「${picked.game.name}」を終了卓にしました\n通知と予定の対象から外れます (Discordのタグの編集も忘れずに)`
}
