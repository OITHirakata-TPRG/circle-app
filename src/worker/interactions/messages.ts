// Botの返信の文言(docs/05-bots.md)。

export const MSG = {
  forbidden: 'この操作を行う権限がありません',
  wrongGuild: 'このサーバーでは使えません',
  error: 'エラーが発生しました',
  discord: 'Discordとの通信に失敗しました。しばらくしてから、やり直してください',
  outside: 'このコマンドは、卓のスレッドの中で実行してください',
  noneForAdd: 'このスレッドに、あなたがGMの卓がありません',
  noneForEnd: 'このスレッドに、あなたがGMの進行中の卓がありません',
  needTable: 'このスレッドには複数の卓があります。table で卓を選んでください',
  outOfRange: '指定できるのは、今日から来月末までです',
  invalidDate: '日付が正しくありません',
  slotTaken: 'この日の同じ時間帯に、すでにこの卓の予定があります',
  invalidChannel:
    '通知先に指定できないスレッドです。対象のフォーラムの、対象のタグが付いたスレッドを選んでください',
  noticeFailed: '手動でお知らせください',
  sessionNotFound: '予定が見つかりませんでした',
} as const
