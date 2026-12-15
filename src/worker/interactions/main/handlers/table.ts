import { createGame } from '../../../services/games'
import { isNotifyChannel } from '../../../services/forum'
import { resolveActor, resolveMentionedUsers } from '../../../services/bot-actor'
import { AppError } from '../../../lib/errors'
import { stringOption, type InteractionContext } from '../../context'
import { TABLE_MEMBER_OPTIONS } from '../commands'
import { MSG } from '../../messages'
import { BotMessage } from '../../types'

/** `/table`(3.2): 卓を作る。通知先は、`channel`、なければ、実行したチャンネル(有効なら)。 */
export async function runTable(ctx: InteractionContext): Promise<string> {
  const { deps, interaction, origin } = ctx
  const actor = await resolveActor(deps, interaction.member)
  if (!actor) throw new BotMessage(MSG.forbidden)

  const name = stringOption(interaction, 'name')
  if (!name || name.length > 50) throw new BotMessage('卓の名前は、1〜50文字で入力してください')

  // 指定されたメンバー(作成した人のほかに、最大 TABLE_MEMBER_OPTIONS 人)。資格のない人がいれば、作らずに知らせる
  const mentioned = Array.from({ length: TABLE_MEMBER_OPTIONS }, (_, index) =>
    stringOption(interaction, `member${index + 1}`),
  ).filter((id): id is string => id !== undefined && id !== interaction.member?.user.id)
  const { users, rejected } = await resolveMentionedUsers(
    deps,
    mentioned,
    interaction.data?.resolved,
  )
  if (rejected.length > 0) {
    throw new BotMessage(
      `メンバーに入れられない人がいます(階級ロールのない人、Botなど): ${rejected.join('、')}\n卓は作成していません`,
    )
  }

  // 明示した通知先が無効なら、エラー(`createGame` が確認する)。省略時は、実行したチャンネルが有効なときだけ使う
  const explicit = stringOption(interaction, 'channel')
  const implicit =
    !explicit && interaction.channel_id && (await isNotifyChannel(deps, interaction.channel_id))
      ? interaction.channel_id
      : null
  const channelId = explicit ?? implicit

  let id: string
  try {
    ;({ id } = await createGame(deps, actor, {
      name,
      notifyChannelId: channelId,
      memberIds: users.map((user) => user.id),
    }))
  } catch (error) {
    if (error instanceof AppError && error.code === 'invalid_notify_channel') {
      throw new BotMessage(MSG.invalidChannel)
    }
    throw error
  }

  const link = `${origin}/games/${id}`
  const GM = `\nGM: <@${actor.discordId}>`
  const members =
    users.length > 0
      ? `\nメンバー: ${users.map((user) => `<@${user.discordId}>`).join(' ')}`
      : '\nメンバー: 未設定'
  return channelId
    ? `卓「${name}」を作成しました \n通知先: <#${channelId}>${GM}${members}\n[Webのリンク](${link})`
    : `卓「${name}」を作成しました \n通知先は未設定です。Webで設定してください。${GM}${members}\n[Webのリンク](${link})`
}
