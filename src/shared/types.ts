// 画面とサーバーで共通の型(docs/04-api.md の1.3)。

export type Period = 'day' | 'night'
export type Audience = 'all' | 'selected'
export type Status = 'ok' | 'ng' | null

export type UserSummary = {
  id: string
  displayName: string
  /** 既定のアイコンの場合も、URLを返す(サーバーで組み立てる) */
  avatarUrl: string
  rankLevel: number | null
  term: number | null
}

export type MeResponse = {
  user: UserSummary
  isAdmin: boolean
  adminAlert: null
  config: { termPrefix: string; termSuffix: string; discordGuildId: string }
}

/** `/login?error=` に入る値。画面は、この値だけで文言を決める。 */
export type LoginError = 'auth' | 'server'
export const LOGIN_ERROR_MESSAGES: Record<LoginError, string> = {
  auth: '認証に失敗しました',
  server: 'エラーが発生しました',
}
