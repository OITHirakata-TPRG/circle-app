// 通知の文面(docs/01-functional.md の8.2)。純粋な関数だけ。メンションの組み立ても、ここで行う。

import { formatMonthDayWeekday, toJstDate, toJstTime } from './time'

/** `12月6日(土) 21:00〜` */
export function formatStart(startAt: number): string {
  return `${formatMonthDayWeekday(toJstDate(startAt))} ${toJstTime(startAt)}〜`
}

/** 参加者のDiscord IDを、`<@…>` の形で、空白区切りにする。空なら、行ごと出さない。 */
function withMentions(discordIds: string[]): string {
  const mentions = discordIds.map((id) => `<@${id}>`).join(',')
  return mentions ? `${mentions}` : ''
}

export function confirmText(discordIds: string[], gameName: string, startAt: number): string {
  return (
    `## 📡通知: [卓予定](<https://www.youtube.com/watch?v=dQw4w9WgXcQ>)を確定しました\n**\`🎲タイトル\`**｜${gameName}\n**\`🗓️開始時刻\`**｜<t:${startAt}:F>\n\n-# __見たらリアクション__👍\n-# ` +
    withMentions(discordIds)
  )
}

export function changeText(
  discordIds: string[],
  gameName: string,
  oldStartAt: number,
  newStartAt: number,
): string {
  return (
    `## 📡通知: [卓予定](<https://www.youtube.com/watch?v=dQw4w9WgXcQ>)を変更しました\n**\`🎲タイトル\`**｜${gameName}\n**\`🗓️開始時刻\`**｜<t:${oldStartAt}:F> → <t:${newStartAt}:F>\n\n-# __見たらリアクション__👍\n-# ` +
    withMentions(discordIds)
  )
}

export function cancelText(discordIds: string[], gameName: string, startAt: number): string {
  return withMentions(discordIds) + `### 予定取消 ー ${gameName}\n${formatStart(startAt)}`
}

/** 当日(送信日と開催日が同じ)は「本日」、それ以外(前日)は「明日」。 */
export function reminderText(
  discordIds: string[],
  gameName: string,
  startAt: number,
  now: number,
): string {
  const day = toJstDate(now) === toJstDate(startAt) ? '本日' : '明日'
  return withMentions(discordIds) + `### 予定通知 ー ${gameName}\n${day} ${formatStart(startAt)}`
}

/**
 * 卓を作成したときの文面。Botの `/table` の返信と、Webでの作成の、通知先への投稿で、同じ形にする。
 * `channelId` がなければ、通知先は未設定として、Webでの設定を案内する。
 */
export function gameCreatedText(input: {
  name: string
  channelId: string | null
  gmDiscordId: string
  memberDiscordIds: string[]
  link: string
}): string {
  const gm = `\nGM: <@${input.gmDiscordId}>`
  const members =
    input.memberDiscordIds.length > 0
      ? `\nメンバー: ${input.memberDiscordIds.map((id) => `<@${id}>`).join(',')}`
      : '\nメンバー: 未設定'
  const head = `卓「${input.name}」を作成しました `
  const channel = input.channelId
    ? `\n通知先: <#${input.channelId}>`
    : '\n通知先は未設定です。Webで設定してください。'
  return `${head}${channel}${gm}${members}\n[Webのリンク](${input.link})`
}
