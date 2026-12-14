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

export type DiscordRole = {
  id: string
  name: string
  /** 色(RGBの整数。0 = 色なし) */
  color: number
  /** 階層の位置(大きいほど上位) */
  position: number
  /** Botや連携が管理するロール(付与できない) */
  managed: boolean
}

export type DiscordEmoji = { id: string; name: string; animated: boolean }

export type DiscordChannel = { id: string; name: string }

/** ロール付与パネルのメッセージ(Discordに送る内容) */
export type PanelMessage = {
  content: string
  components: unknown[]
}

/** フォーラムのスレッド(通知先の候補) */
export type DiscordThread = {
  id: string
  name: string
  /** フォーラムのチャンネルID */
  parentId: string | null
  /** 付いているタグのID */
  tagIds: string[]
  archived: boolean
  locked: boolean
}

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

/** ロール付与Botのトークンで行う操作(パネルのボタンで、メンバーのロールを付与・解除する)。 */
export interface RolesClient {
  addRole(userId: string, roleId: string, reason: string): Promise<void>
  removeRole(userId: string, roleId: string, reason: string): Promise<void>
  /** パネルのメッセージを、新しく投稿する(通知は抑える)。投稿したメッセージのIDを返す */
  postPanel(channelId: string, message: PanelMessage): Promise<string>
  /** 投稿済みのパネルのメッセージを、編集する */
  editPanel(channelId: string, messageId: string, message: PanelMessage): Promise<void>
  /** パネルのメッセージを削除する(すでにない場合は、成功として扱う) */
  deletePanel(channelId: string, messageId: string): Promise<void>
}

/** サーバー情報の読み取りは、すべて予定管理Bot(メイン)のトークンで行う。 */
export interface DiscordClient {
  /** サーバーの全メンバー(ページ送りして、すべて取得する) */
  listMembers(): Promise<DiscordMember[]>
  /** 1人のメンバー。サーバーのメンバーでなければ null */
  getMember(userId: string): Promise<DiscordMember | null>
  listRoles(): Promise<DiscordRole[]>
  /**
   * メッセージの投稿(スレッドにも使う。アーカイブ済みのスレッドは、自動で解除される)。
   * `mentionUserIds` に挙げた人だけに、メンションが飛ぶ(省略すると、誰にも飛ばない)。
   */
  postMessage(channelId: string, content: string, mentionUserIds?: string[]): Promise<void>
  /** 対象のフォーラム配下のスレッド(アクティブと、アーカイブ済みの公開スレッド)。タグ・ロックの絞り込みは、呼び出し側で行う */
  listForumThreads(): Promise<DiscordThread[]>
  /**
   * 「処理中」で返したInteractionの返信を、結果で置き換える(`PATCH /webhooks/{app}/{token}/messages/@original`)。
   * Interactionのトークンで認証するので、Botのトークンは使わない。
   */
  editOriginalResponse(
    applicationId: string,
    interactionToken: string,
    content: string,
  ): Promise<void>
  /** 1つのスレッド。存在しなければ null */
  getThread(threadId: string): Promise<DiscordThread | null>
  /** サーバーのカスタム絵文字 */
  listEmojis(): Promise<DiscordEmoji[]>
  /** サーバーのテキストチャンネル(パネルの送信先の候補) */
  listTextChannels(): Promise<DiscordChannel[]>
}
