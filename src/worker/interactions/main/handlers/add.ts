import { formatStart } from '../../../../shared/notify-text'
import { formatMonthDayWeekday, toJstDate, toJstTime, todayJst } from '../../../../shared/time'
import { AppError } from '../../../lib/errors'
import { resolveActor } from '../../../services/bot-actor'
import { pickGame } from '../../../services/bot-games'
import { createSession } from '../../../services/sessions'
import { numberOption, stringOption, type InteractionContext } from '../../context'
import { MSG } from '../../messages'
import { BotMessage } from '../../types'
import { resolveAddDate } from '../date'

const pad = (value: number) => String(value).padStart(2, '0')

/** `/add`(3.3): 卓のスレッドの中で、回を確定する。参加者の範囲は、常に「全員」。 */
export async function runAdd(ctx: InteractionContext): Promise<string> {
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
  if (picked.kind === 'none') throw new BotMessage(MSG.noneForAdd)
  if (picked.kind === 'need_table') throw new BotMessage(MSG.needTable)

  const day = numberOption(interaction, 'day')
  const hour = numberOption(interaction, 'hour')
  if (day === undefined || hour === undefined) throw new BotMessage(MSG.invalidDate)
  const resolved = resolveAddDate(todayJst(deps.now), day, numberOption(interaction, 'month'))
  if ('error' in resolved) {
    throw new BotMessage(resolved.error === 'invalid' ? MSG.invalidDate : MSG.outOfRange)
  }

  let result
  try {
    result = await createSession(deps, actor, picked.game.id, {
      date: resolved.date,
      startTime: `${pad(hour)}:${pad(numberOption(interaction, 'minute') ?? 0)}`,
    })
  } catch (error) {
    if (error instanceof AppError) {
      if (error.code === 'slot_taken') throw new BotMessage(MSG.slotTaken)
      // 今日の、すでに過ぎた時刻(`validation_error`)も、過去として拒否する
      if (error.code === 'out_of_range' || error.code === 'validation_error') {
        throw new BotMessage(MSG.outOfRange)
      }
    }
    throw error
  }

  const { session, notice } = result
  const head = `${formatStart(session.startAt)} ー ${picked.game.name}`
  if (notice === 'failed') {
    return `予定は確定しましたが通知の送信に失敗しました\n${MSG.noticeFailed}\n${head}`
  }
  const notifyAt = session.notifyAt
    ? `${formatMonthDayWeekday(toJstDate(session.notifyAt))} ${toJstTime(session.notifyAt)}`
    : 'なし'
  return `### 予定を確定しました\n${head}\n通知時間 : ${notifyAt}`
}
