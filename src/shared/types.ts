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

export type ScheduleEntry = {
  date: string
  dayStatus: Status
  dayNote: string | null
  nightStatus: Status
  nightNote: string | null
}

/** 自分が参加する、確定済みの回がある枠(予定のロック) */
export type Lock = {
  date: string
  period: Period
  gameId: string
  gameName: string
  sessionId: string
}

export type ScheduleResponse = { entries: ScheduleEntry[]; locks: Lock[] }

/** `PATCH /api/me/schedule/:date` の入力。変更する項目だけを送る(`null` は、未入力に戻す) */
export type SchedulePatch = Partial<Omit<ScheduleEntry, 'date'>>

export type SchedulePatchResponse = {
  /** 4項目がすべて空になると、行を削除して `null` */
  entry: ScheduleEntry | null
  /** 予定のある枠を `ok` にする更新は無視して、その枠を入れる */
  ignored: Period[]
}

export type HomeGame = {
  id: string
  name: string
  next: { sessionId: string; startAt: number; period: Period } | null
}
export type HomeResponse = { games: HomeGame[] }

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
