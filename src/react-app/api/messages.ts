import { ApiError } from './client'

// APIのエラーコードごとの、画面の文言(docs/01-functional.md の12.2)
const MESSAGES: Record<string, string> = {
  validation_error: '入力内容を確認してください',
  out_of_range: '指定できるのは、今日から来月末までです',
  invalid_notify_channel:
    '通知先に指定できないスレッドです。対象のフォーラムの、対象のタグが付いたスレッドを選んでください',
  login_failed: '認証に失敗しました',
  login_id_taken: 'このログインIDは、使えません。別のIDにしてください',
  role_not_allowed: '付与できないロールが含まれています。ロールを選び直してください',
  gm_required: 'GMは、メンバーから外せません',
  slot_taken: 'この日の同じ時間帯に、すでにこの卓の予定があります',
  notice_disabled: '当日通知なしの予定です',
  unauthorized: 'ログインが必要です',
  forbidden: 'この操作を行う権限がありません',
  not_found: '見つかりませんでした',
  rate_limited: '操作が多すぎます。しばらくしてから、やり直してください',
  cooldown: '同期は、1分に1回までです',
  discord_error: 'Discordとの通信に失敗しました。しばらくしてから、やり直してください',
  service_unavailable: '現在、ご利用いただけません',
  server_error: 'エラーが発生しました',
}

/** 失敗の文言。通信できなかったときは、その旨を出す。 */
export function messageOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return '通信できませんでした。しばらくしてから、やり直してください'
    // ロール付与Botに、投稿の権限がないとき(docs/02-ui.md の6.11)
    if (error.code === 'discord_error' && error.reason === 'discord_403')
      return 'ロール付与Botに、このチャンネルへの投稿権限がありません'
    return MESSAGES[error.code] ?? MESSAGES.server_error!
  }
  return MESSAGES.server_error!
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}
