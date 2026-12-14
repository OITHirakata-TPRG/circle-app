// Discordのリクエスト・応答の形(使うところだけ)。docs/05-bots.md、docs/06-internals.md の9章。

export type InteractionUser = {
  id: string
  username: string
  global_name?: string | null
  avatar?: string | null
  bot?: boolean
}

export type InteractionMember = {
  user: InteractionUser
  nick?: string | null
  roles: string[]
}

export type CommandOption = {
  name: string
  type: number
  value?: string | number | boolean
  focused?: boolean
  options?: CommandOption[]
}

export type Interaction = {
  id: string
  type: number
  application_id: string
  token: string
  guild_id?: string
  channel_id?: string
  member?: InteractionMember
  data?: {
    name?: string
    custom_id?: string
    options?: CommandOption[]
    /** ユーザー・チャンネルのオプションで選ばれたものの情報(メンバーのロールを含む) */
    resolved?: {
      users?: Record<string, InteractionUser>
      members?: Record<string, { nick?: string | null; roles: string[] }>
    }
  }
}

export const InteractionType = { Ping: 1, Command: 2, Component: 3, Autocomplete: 4 } as const

export type InteractionResponse = { type: number; data?: Record<string, unknown> }

/** 本人にだけ見える(ephemeral) */
export const FLAG_EPHEMERAL = 64
/** 通知を抑える */
export const FLAG_SUPPRESS_NOTIFICATIONS = 4096
/** Components V2 */
export const FLAG_COMPONENTS_V2 = 32768

/** 利用者に、そのまま見せる文言のエラー(ハンドラが投げる)。 */
export class BotMessage extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BotMessage'
  }
}
