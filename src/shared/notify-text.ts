// 通知の文面(docs/01-functional.md の8.2)。純粋な関数だけ。メンションの組み立ても、ここで行う。

import { formatMonthDayWeekday, toJstDate, toJstTime } from './time'

/** `12月6日(土) 21:00〜` */
export function formatStart(startAt: number): string {
  return `${formatMonthDayWeekday(toJstDate(startAt))} ${toJstTime(startAt)}〜`
}

/** 参加者のDiscord IDを、`<@…>` の形で、空白区切りにする。空なら、行ごと出さない。 */
function withMentions(discordIds: string[], body: string): string {
  const mentions = discordIds.map((id) => `<@${id}>`).join(' ')
  return mentions ? `${mentions}\n${body}` : body
}

export function confirmText(discordIds: string[], gameName: string, startAt: number): string {
  return withMentions(discordIds, `### 予定確定 ー ${gameName}\n${formatStart(startAt)}`)
}

export function changeText(
  discordIds: string[],
  gameName: string,
  oldStartAt: number,
  newStartAt: number,
): string {
  return withMentions(
    discordIds,
    `### 予定変更 ー ${gameName}\n${formatStart(oldStartAt)} → ${formatStart(newStartAt)}`,
  )
}

export function cancelText(discordIds: string[], gameName: string, startAt: number): string {
  return withMentions(discordIds, `### 予定取消 ー ${gameName}\n${formatStart(startAt)}`)
}

/** 当日(送信日と開催日が同じ)は「本日」、それ以外(前日)は「明日」。 */
export function reminderText(
  discordIds: string[],
  gameName: string,
  startAt: number,
  now: number,
): string {
  const day = toJstDate(now) === toJstDate(startAt) ? '本日' : '明日'
  return withMentions(discordIds, `${day} ${toJstTime(startAt)}〜 ー ${gameName}`)
}
