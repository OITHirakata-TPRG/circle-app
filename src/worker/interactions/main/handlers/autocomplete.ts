import { formatSlashDate, toJstDate, toJstTime } from '../../../../shared/time'
import { resolveActor } from '../../../services/bot-actor'
import { manageableGames, removableChoices } from '../../../services/bot-games'
import type { InteractionContext } from '../../context'
import { autocompleteChoices } from '../../responses'
import type { InteractionResponse } from '../../types'

const matches = (text: string, query: string) => text.toLowerCase().includes(query.toLowerCase())

/** オートコンプリート(3.3の `table`、3.4の `session`、3.5の `table`)。権限のない人・スレッドの外では、空の候補。 */
export async function runAutocomplete(ctx: InteractionContext): Promise<InteractionResponse> {
  const { deps, interaction } = ctx
  const focused = interaction.data?.options?.find((option) => option.focused)
  const query = typeof focused?.value === 'string' ? focused.value : ''
  const actor = await resolveActor(deps, interaction.member)
  if (!actor || !focused) return autocompleteChoices([])

  if (interaction.data?.name === 'remove' && focused.name === 'session') {
    const choices = (await removableChoices(deps, actor, interaction.channel_id))
      .map((session) => ({
        id: session.id,
        name: `${session.gameName} ${formatSlashDate(toJstDate(session.startAt))} ${toJstTime(session.startAt)}`,
      }))
      .filter((choice) => matches(choice.name, query))
      .map((choice) => ({ name: choice.name.slice(0, 100), value: choice.id }))
    return autocompleteChoices(choices)
  }

  if (focused.name === 'table') {
    const { games } = await manageableGames(deps, actor, interaction.channel_id)
    return autocompleteChoices(
      games
        .filter((game) => matches(game.name, query))
        .map((game) => ({ name: game.name.slice(0, 100), value: game.id })),
    )
  }
  return autocompleteChoices([])
}
