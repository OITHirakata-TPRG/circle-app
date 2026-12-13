import { createGame } from '../../../services/games'
import { isNotifyChannel } from '../../../services/forum'
import { resolveActor } from '../../../services/bot-actor'
import { AppError } from '../../../lib/errors'
import { stringOption, type InteractionContext } from '../../context'
import { MSG } from '../../messages'
import { BotMessage } from '../../types'

/** `/table`(3.2): 卓を作る。通知先は、`channel`、なければ、実行したチャンネル(有効なら)。 */
export async function runTable(ctx: InteractionContext): Promise<string> {
  const { deps, interaction, origin } = ctx
  const actor = await resolveActor(deps, interaction.member)
  if (!actor) throw new BotMessage(MSG.forbidden)

  const name = stringOption(interaction, 'name')
  if (!name || name.length > 50) throw new BotMessage('卓の名前は、1〜50文字で入力してください')

  // 明示した通知先が無効なら、エラー(`createGame` が確認する)。省略時は、実行したチャンネルが有効なときだけ使う
  const explicit = stringOption(interaction, 'channel')
  const implicit =
    !explicit && interaction.channel_id && (await isNotifyChannel(deps, interaction.channel_id))
      ? interaction.channel_id
      : null
  const channelId = explicit ?? implicit

  let id: string
  try {
    ;({ id } = await createGame(deps, actor, { name, notifyChannelId: channelId }))
  } catch (error) {
    if (error instanceof AppError && error.code === 'invalid_notify_channel') {
      throw new BotMessage(MSG.invalidChannel)
    }
    throw error
  }

  const link = `${origin}/games/${id}`
  return channelId
    ? `卓「${name}」を作成しました。通知先: ${explicit ? '指定したスレッド' : 'このスレッド'}。${link}`
    : `卓「${name}」を作成しました。通知先は未設定です。Webで設定してください。${link}`
}
