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

// ---- 卓と回(docs/04-api.md の5章・6章) ----

export type GameStatus = 'active' | 'ended'

/** 当日通知の状態(docs/03-data.md の4.7) */
export type NotifyState = 'none' | 'pending' | 'retrying' | 'failed' | 'sent'

/** 通知の結果。通知の送信は段階④で実装するまで、常に `skipped` */
export type NoticeResult = 'sent' | 'skipped' | 'failed'

export type NextSession = { sessionId: string; startAt: number; period: Period }

export type GameListItem = {
  id: string
  name: string
  status: GameStatus
  gm: UserSummary | null
  memberCount: number
  notifyChannelSet: boolean
  next: NextSession | null
}

export type SessionDetail = {
  id: string
  gameId: string
  date: string
  period: Period
  startAt: number
  audience: Audience
  /** `audience = 'selected'` のときだけ。`'all'` は null */
  participants: UserSummary[] | null
  /** GM・管理者にだけ返す(それ以外は null) */
  notifyAt: number | null
  notifyState: NotifyState | null
}

export type GameDetail = {
  id: string
  name: string
  status: GameStatus
  gm: UserSummary | null
  notify: { channelId: string } | null
  members: UserSummary[]
  upcomingSessions: SessionDetail[]
  pastSessions: { items: SessionDetail[]; nextCursor: string | null }
  permissions: { canEdit: boolean; canManageSessions: boolean }
}

export type SessionInput = {
  date: string
  startTime: string
  /** 0〜23。`null` は通知しない。省略は、既定の11(作成)/ 今の時刻を維持(変更) */
  notifyHour?: number | null
  audience?: Audience
  memberIds?: string[]
  notice?: boolean
}

export type SessionPreview = {
  startAt: number
  period: Period
  notifyAt: number | null
  participants: UserSummary[]
  warnings: {
    unavailable: UserSummary[]
    conflicts: { user: UserSummary; gameName: string }[]
    unanswered: UserSummary[]
  }
}

export type SessionResult = { session: SessionDetail; notice: NoticeResult }

export type AvailabilityLock = { date: string; period: Period; gameId: string; gameName: string }

export type AvailabilityResponse = {
  members: { user: UserSummary; entries: ScheduleEntry[]; locks: AvailabilityLock[] }[]
  sessions: SessionDetail[]
}

export type CalendarSession = {
  id: string
  gameId: string
  gameName: string
  date: string
  period: Period
  startAt: number
  isParticipant: boolean
  /** 参加者(「全員」の回は卓のメンバー、限定の回は選ばれた人) */
  members: UserSummary[]
}

/** 管理者にだけ入る警告(Node.jsのサポート期限)。警告がなければ、`adminAlert` は null */
export type AdminAlert = {
  nodeEol: {
    level: Exclude<NodeEolLevel, 'ok'>
    major: number | null
    eolDate: string
    daysLeft: number
    enforced: boolean
  }
}

export type MeResponse = {
  user: UserSummary
  isAdmin: boolean
  adminAlert: AdminAlert | null
  config: {
    termPrefix: string
    termSuffix: string
    discordGuildId: string
    /** ロール付与Botを使うか(false なら、管理画面のロール付与パネルを出さない) */
    rolesBotEnabled: boolean
  }
}

/** `/login?error=` に入る値。画面は、この値だけで文言を決める。 */
export type LoginError = 'auth' | 'server'
export const LOGIN_ERROR_MESSAGES: Record<LoginError, string> = {
  auth: '認証に失敗しました',
  server: 'エラーが発生しました',
}

/** 通知先の候補(フォーラムのスレッド) */
export type ForumThread = {
  id: string
  name: string
  archived: boolean
  /** すでに、このスレッドを通知先にしている卓(参考の表示。選択は妨げない) */
  linkedGames: { id: string; name: string; status: GameStatus }[]
}

// ---- 管理(docs/04-api.md の7章) ----

export type SyncCounts = { created: number; updated: number; left: number; returned: number }

export type NodeEolLevel = 'ok' | 'warn' | 'critical' | 'expired'

export type NodeEolStatus = {
  major: number | null
  eolDate: string | null
  daysLeft: number | null
  level: NodeEolLevel
  /** 期限後の停止が、有効か(非常用の `NODE_EOL_ENFORCE=off` のときは false) */
  enforced: boolean
}

export type AdminStatus = {
  lastSync: {
    at: number
    source: 'cron' | 'web'
    ok: boolean
    counts: SyncCounts | null
    error: string | null
  } | null
  /** 最後に成功した同期から、36時間以上経っているか */
  syncStale: boolean
  nodeEol: NodeEolStatus
  gracePeriod: { displayName: string; leftAt: number; deleteAt: number }[]
  notifyFailures: {
    sessionId: string
    gameId: string
    gameName: string
    startAt: number
    attempts: number
    error: string | null
  }[]
  gmlessGames: { id: string; name: string }[]
}

export type AuditLogItem = {
  id: string
  at: number
  actorId: string
  actorName: string
  action: string
  targetType: string
  targetId: string
  detail: string | null
  byAdmin: boolean
  source: 'web' | 'discord' | 'cron'
}

export type AuditLogResponse = { items: AuditLogItem[]; nextCursor: string | null }

/** 階級の番号と、ロールの名前 */
export type RankInfo = { level: number; name: string }

export type AdminMember = {
  user: UserSummary
  discordId: string
  isAdmin: boolean
  leftAt: number | null
  createdAt: number
}

export type AdminMemberDetail = AdminMember & {
  games: { id: string; name: string; status: GameStatus; isGm: boolean }[]
}

// ---- ロール付与パネル(docs/04-api.md の7.6) ----

export type RolePanelItem = {
  roleId: string
  label: string | null
  emojiName: string | null
  emojiId: string | null
  emojiAnimated: boolean
}

export type RolePanelInput = {
  channelId: string
  content: string
  items: RolePanelItem[]
}

export type RolePanelDetail = RolePanelInput & { id: string; messageId: string | null }

export type RolePanelListItem = {
  id: string
  channelId: string
  messageId: string | null
  content: string
  itemCount: number
}

export type PanelRole = { id: string; name: string; color: number }
