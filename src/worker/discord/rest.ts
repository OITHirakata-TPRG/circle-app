import { log } from '../lib/log'
import {
  DiscordError,
  type DiscordChannel,
  type DiscordClient,
  type DiscordEmoji,
  type DiscordMember,
  type DiscordReason,
  type DiscordRole,
  type DiscordThread,
} from './types'

const API = 'https://discord.com/api/v10'
const TIMEOUT_MS = 5000
// 無料プランの、1回の実行あたりの外部リクエストの上限は50回。45回を超えたら、それ以上は呼ばない
const REQUEST_BUDGET = 45
const USER_AGENT = 'DiscordBot (circle-app, 1.0)'

function reasonOf(status: number): DiscordReason {
  if (status === 401) return 'discord_401'
  if (status === 403) return 'discord_403'
  if (status === 404) return 'discord_404'
  if (status === 429) return 'discord_429'
  return 'discord_5xx'
}

type RawThread = {
  id: string
  name: string
  parent_id?: string | null
  applied_tags?: string[]
  thread_metadata?: { archived?: boolean; locked?: boolean }
}

const toThread = (raw: RawThread): DiscordThread => ({
  id: raw.id,
  name: raw.name,
  parentId: raw.parent_id ?? null,
  tagIds: raw.applied_tags ?? [],
  archived: raw.thread_metadata?.archived ?? false,
  locked: raw.thread_metadata?.locked ?? false,
})

export function createRestClient(options: {
  token: string
  guildId: string
  forumChannelId?: string
}): DiscordClient {
  let requests = 0

  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    if (requests >= REQUEST_BUDGET) throw new DiscordError('discord_budget')
    requests += 1
    try {
      return await fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bot ${options.token}`,
          'User-Agent': USER_AGENT,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
      throw new DiscordError(timedOut ? 'discord_timeout' : 'discord_5xx')
    }
  }

  /** 失敗は、理由コードの例外にする。GETの一時的な失敗(5xx、通信エラー)だけ、1回再試行する。 */
  async function request(method: string, path: string, body?: unknown): Promise<Response> {
    let response: Response | undefined
    let failure: DiscordError | undefined
    for (let attempt = 0; attempt < (method === 'GET' ? 2 : 1); attempt++) {
      try {
        response = await send(method, path, body)
        failure = undefined
      } catch (error) {
        if (!(error instanceof DiscordError)) throw error
        failure = error
        response = undefined
      }
      if (response && response.status < 500) break
      if (failure?.reason === 'discord_budget') break
    }
    if (failure) {
      log('discord.error', { method, reason: failure.reason })
      throw failure
    }
    if (!response) throw new DiscordError('discord_5xx')
    return response
  }

  async function json<T>(method: string, path: string): Promise<T> {
    const response = await request(method, path)
    if (!response.ok) {
      const reason = reasonOf(response.status)
      log('discord.error', { method, reason })
      throw new DiscordError(reason)
    }
    return (await response.json()) as T
  }

  return {
    async listMembers() {
      const members: DiscordMember[] = []
      let after = '0'
      for (;;) {
        const page = await json<DiscordMember[]>(
          'GET',
          `/guilds/${options.guildId}/members?limit=1000&after=${after}`,
        )
        members.push(...page)
        if (page.length < 1000) return members
        after = page[page.length - 1]!.user.id
      }
    },

    async getMember(userId) {
      const response = await request('GET', `/guilds/${options.guildId}/members/${userId}`)
      if (response.status === 404) return null
      if (!response.ok) {
        const reason = reasonOf(response.status)
        log('discord.error', { method: 'GET', reason })
        throw new DiscordError(reason)
      }
      return (await response.json()) as DiscordMember
    },

    listRoles() {
      return json<DiscordRole[]>('GET', `/guilds/${options.guildId}/roles`)
    },

    async listForumThreads() {
      const forum = options.forumChannelId
      if (!forum) return []
      // アクティブなスレッドは、サーバー全体から取れるので、親で絞る。アーカイブ済みは、フォーラムから(1ページ分)
      const [active, archived] = await Promise.all([
        json<{ threads: RawThread[] }>('GET', `/guilds/${options.guildId}/threads/active`),
        json<{ threads: RawThread[] }>(
          'GET',
          `/channels/${forum}/threads/archived/public?limit=100`,
        ),
      ])
      return [
        ...active.threads.filter((thread) => thread.parent_id === forum),
        ...archived.threads,
      ].map(toThread)
    },

    async listEmojis() {
      const raw = await json<{ id: string; name: string; animated?: boolean }[]>(
        'GET',
        `/guilds/${options.guildId}/emojis`,
      )
      return raw.map((emoji): DiscordEmoji => ({
        id: emoji.id,
        name: emoji.name,
        animated: emoji.animated ?? false,
      }))
    },

    async listTextChannels() {
      // 0 = テキスト、5 = お知らせ
      const raw = await json<{ id: string; name: string; type: number; position?: number }[]>(
        'GET',
        `/guilds/${options.guildId}/channels`,
      )
      return raw
        .filter((channel) => channel.type === 0 || channel.type === 5)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((channel): DiscordChannel => ({ id: channel.id, name: channel.name }))
    },

    async getThread(threadId) {
      const response = await request('GET', `/channels/${threadId}`)
      if (response.status === 404) return null
      if (!response.ok) {
        const reason = reasonOf(response.status)
        log('discord.error', { method: 'GET', reason })
        throw new DiscordError(reason)
      }
      return toThread((await response.json()) as RawThread)
    },

    async editOriginalResponse(applicationId, interactionToken, content) {
      // Interactionのトークンで認証する(Botのトークンは、送らない)
      if (requests >= REQUEST_BUDGET) throw new DiscordError('discord_budget')
      requests += 1
      let response: Response
      try {
        response = await fetch(
          `${API}/webhooks/${applicationId}/${interactionToken}/messages/@original`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
            body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          },
        )
      } catch (error) {
        const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
        throw new DiscordError(timedOut ? 'discord_timeout' : 'discord_5xx')
      }
      if (!response.ok) {
        const reason = reasonOf(response.status)
        log('discord.error', { method: 'PATCH', reason })
        throw new DiscordError(reason)
      }
    },

    async postMessage(channelId, content, mentionUserIds = []) {
      const response = await request('POST', `/channels/${channelId}/messages`, {
        content,
        allowed_mentions: { parse: [], users: mentionUserIds },
      })
      if (!response.ok) {
        const reason = reasonOf(response.status)
        log('discord.error', { method: 'POST', reason })
        throw new DiscordError(reason)
      }
    },
  }
}
