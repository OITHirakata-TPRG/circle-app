// エラーの形は docs/04-api.md の1.6。

export type ErrorCode =
  | 'validation_error'
  | 'out_of_range'
  | 'invalid_notify_channel'
  | 'role_not_allowed'
  | 'login_failed'
  | 'login_id_taken'
  | 'gm_required'
  | 'slot_taken'
  | 'notice_disabled'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'payload_too_large'
  | 'rate_limited'
  | 'cooldown'
  | 'discord_error'
  | 'service_unavailable'
  | 'server_error'

/** APIが、そのまま返せるエラー。`message` は開発者向けで、内部の詳細を含めない。 */
export class AppError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 502 | 503,
    readonly code: ErrorCode,
    message: string,
    readonly headers?: Record<string, string>,
    /** 画面が文言を出し分けるための、Discordの理由コード(`discord_403` など)。秘密を含まない */
    readonly reason?: string,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const errors = {
  unauthorized: () => new AppError(401, 'unauthorized', 'ログインが必要です'),
  forbidden: () => new AppError(403, 'forbidden', '権限がありません'),
  notFound: () => new AppError(404, 'not_found', '見つかりませんでした'),
  outOfRange: () => new AppError(400, 'out_of_range', '指定できるのは、今日から来月末までです'),
  gmRequired: () => new AppError(400, 'gm_required', 'メンバーに、GMを含めてください'),
  invalidNotifyChannel: () =>
    new AppError(400, 'invalid_notify_channel', '通知先に指定できないスレッドです'),
  noticeDisabled: () =>
    new AppError(409, 'notice_disabled', 'この回は、当日の通知を行わない設定です'),
  slotTaken: () => new AppError(409, 'slot_taken', '同じ卓の、同じ日・昼夜に、すでに回があります'),
  validation: (message: string) => new AppError(400, 'validation_error', message),
  rateLimited: (retryAfterSeconds: number) =>
    new AppError(429, 'rate_limited', '短時間に呼びすぎています', {
      'Retry-After': String(retryAfterSeconds),
    }),
  cooldown: (retryAfterSeconds: number) =>
    new AppError(429, 'cooldown', '同期は、1分に1回までです', {
      'Retry-After': String(retryAfterSeconds),
    }),
  discord: () => new AppError(502, 'discord_error', 'Discordとの通信に失敗しました'),
  loginFailed: () => new AppError(401, 'login_failed', '認証に失敗しました'),
  loginIdTaken: () => new AppError(409, 'login_id_taken', 'このログインIDは、使えません'),
  roleNotAllowed: () => new AppError(400, 'role_not_allowed', '付与できないロールが含まれています'),
  /** 理由コードつきのDiscordの失敗(ロール付与パネルの送信など) */
  discordWithReason: (reason: string) =>
    new AppError(502, 'discord_error', 'Discordとの通信に失敗しました', undefined, reason),
  serviceUnavailable: () => new AppError(503, 'service_unavailable', '現在、ご利用いただけません'),
  server: () => new AppError(500, 'server_error', 'エラーが発生しました'),
}
