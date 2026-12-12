// Discordのクライアントのインターフェース。本物(rest.ts)とモック(mock.ts)を差し替えられる。

export type DiscordUser = {
  id: string
  username: string
  global_name?: string | null
  avatar?: string | null
  bot?: boolean
}

export type DiscordMember = {
  user: DiscordUser
  nick?: string | null
  roles: string[]
}

export type DiscordRole = { id: string; name: string }

/** ログにだけ残す理由コード(docs/06-internals.md の4.2)。HTTPの失敗は、利用者には `discord_error`(502)として見せる。 */
export type DiscordReason =
  | 'discord_401'
  | 'discord_403'
  | 'discord_404'
  | 'discord_429'
  | 'discord_5xx'
  | 'discord_timeout'
  | 'discord_budget'

export class DiscordError extends Error {
  constructor(readonly reason: DiscordReason) {
    super(reason)
    this.name = 'DiscordError'
  }
}

/** サーバー情報の読み取りは、すべて予定管理Bot(メイン)のトークンで行う。 */
export interface DiscordClient {
  /** サーバーの全メンバー(ページ送りして、すべて取得する) */
  listMembers(): Promise<DiscordMember[]>
  /** 1人のメンバー。サーバーのメンバーでなければ null */
  getMember(userId: string): Promise<DiscordMember | null>
  listRoles(): Promise<DiscordRole[]>
  /** 管理用チャンネルへの投稿(メンションなし) */
  postMessage(channelId: string, content: string): Promise<void>
}
