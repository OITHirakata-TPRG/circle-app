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

/** 見出しの「卓予定」。`link`(サイトのURL)があれば、リンクにする。 */
function noticeTitle(link?: string): string {
  return link ? `[卓予定](<${link}>)` : '卓予定'
}

export function confirmText(
  discordIds: string[],
  gameName: string,
  startAt: number,
  link?: string,
): string {
  return (
    `## 📡通知: ${noticeTitle(link)}を確定しました\n**\`🎲タイトル\`**｜${gameName}\n**\`🗓️開始時刻\`**｜<t:${startAt}:F>\n\n-# __見たらリアクション__👍\n-# ` +
    withMentions(discordIds)
  )
}

export function changeText(
  discordIds: string[],
  gameName: string,
  oldStartAt: number,
  newStartAt: number,
  link?: string,
): string {
  return (
    `## 📡通知: ${noticeTitle(link)}を変更しました\n**\`🎲タイトル\`**｜${gameName}\n**\`🗓️開始時刻\`**｜<t:${oldStartAt}:F> → <t:${newStartAt}:F>\n\n-# __見たらリアクション__👍\n-# ` +
    withMentions(discordIds)
  )
}

export function cancelText(
  discordIds: string[],
  gameName: string,
  startAt: number,
  link?: string,
): string {
  return (
    `## 📡通知: ${noticeTitle(link)}を取り消しました\n**\`🎲タイトル\`**｜${gameName}\n**\`🗓️開始時刻\`**｜<t:${startAt}:F>\n\n-# __見たらリアクション__👍\n-# ` +
    withMentions(discordIds)
  )
}

/** 当日(送信日と開催日が同じ)は「本日」、それ以外(前日)は「明日」。 */
export function reminderText(
  discordIds: string[],
  gameName: string,
  startAt: number,
  now: number,
): string {
  const day = toJstDate(now) === toJstDate(startAt) ? '本日' : '明日'
  return (
    `### 予定通知 ー ${gameName}\n${day} ${formatStart(startAt)}\n\n-# __見たらリアクション__👍\n-#` +
    withMentions(discordIds)
  )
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

/**
 * Webで卓を終了卓にしたときの文面。Botの `/end-table` の返信と同じ文面に、リンクを付ける。
 */
export function gameEndedText(input: { name: string; link: string }): string {
  return `卓「${input.name}」を終了卓にしました\n通知と予定の対象から外れます (Discordのタグの編集も忘れずに)\n[Webのリンク](${input.link})`
}
