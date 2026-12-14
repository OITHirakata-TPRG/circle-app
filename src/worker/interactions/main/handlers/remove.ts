import { formatStart } from '../../../../shared/notify-text'
import { AppError } from '../../../lib/errors'
import { resolveActor } from '../../../services/bot-actor'
import { removeSessionByBot } from '../../../services/bot-games'
import { stringOption, type InteractionContext } from '../../context'
import { MSG } from '../../messages'
import { BotMessage } from '../../types'

/** `/remove`(3.4): 回を取り消す。権限は、実行のたびに確認する(候補の値は、偽造できる)。 */
export async function runRemove(ctx: InteractionContext): Promise<string> {
  const { deps, interaction } = ctx
  const actor = await resolveActor(deps, interaction.member)
  if (!actor) throw new BotMessage(MSG.forbidden)
  const sessionId = stringOption(interaction, 'session')
  if (!sessionId) throw new BotMessage(MSG.sessionNotFound)

  try {
    const { gameName, startAt, notice } = await removeSessionByBot(
      deps,
      actor,
      interaction.channel_id,
      sessionId,
    )
    const head = `${formatStart(startAt)} ー ${gameName}`
    return notice === 'failed'
      ? `予定を取り消しましたが通知の送信に失敗しました\n${MSG.noticeFailed}\n${head}`
      : `### 予定を取り消しました\n${head}`
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') {
      throw new BotMessage(MSG.sessionNotFound)
    }
    throw error
  }
}
