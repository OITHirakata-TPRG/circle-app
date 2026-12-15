// ロール付与Botの、ロールの付与・解除(docs/05-bots.md の4.2)。ボタンの押下には、2.5秒以内に応えるので、タイムアウトは短い。

import type { AppConfig } from '../env'
import { log } from '../lib/log'
import { DiscordError, type DiscordReason, type PanelMessage, type RolesClient } from './types'

const API = 'https://discord.com/api/v10'
const TIMEOUT_MS = 2500
// 管理画面からの、パネルの送信・編集・削除は、ボタンの応答ほど急がない
const PANEL_TIMEOUT_MS = 5000
const USER_AGENT = 'DiscordBot (circle-app, 1.0)'

function reasonOf(status: number): DiscordReason {
  if (status === 401) return 'discord_401'
  if (status === 403) return 'discord_403'
  if (status === 404) return 'discord_404'
  if (status === 429) return 'discord_429'
  return 'discord_5xx'
}

export function createRestRolesClient(options: { token: string; guildId: string }): RolesClient {
  async function change(method: 'PUT' | 'DELETE', userId: string, roleId: string, reason: string) {
    let response: Response
    try {
      response = await fetch(`${API}/guilds/${options.guildId}/members/${userId}/roles/${roleId}`, {
        method,
        headers: {
          Authorization: `Bot ${options.token}`,
          'User-Agent': USER_AGENT,
          // 監査ログの理由。日本語なので、URLエンコードして送る
          'X-Audit-Log-Reason': encodeURIComponent(reason),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
      log('discord.error', { method, reason: timedOut ? 'discord_timeout' : 'discord_5xx' })
      throw new DiscordError(timedOut ? 'discord_timeout' : 'discord_5xx')
    }
    if (!response.ok) {
      const reasonCode = reasonOf(response.status)
      log('discord.error', { method, reason: reasonCode })
      throw new DiscordError(reasonCode)
    }
  }

  async function panelRequest(
    method: 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<Response> {
    let response: Response
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bot ${options.token}`,
          'User-Agent': USER_AGENT,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(PANEL_TIMEOUT_MS),
      })
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
      log('discord.error', { method, reason: timedOut ? 'discord_timeout' : 'discord_5xx' })
      throw new DiscordError(timedOut ? 'discord_timeout' : 'discord_5xx')
    }
    return response
  }

  function fail(method: string, status: number): never {
    const reasonCode = reasonOf(status)
    log('discord.error', { method, reason: reasonCode })
    throw new DiscordError(reasonCode)
  }

  // 通知は抑える(`flags: 4096`)。メンションは、飛ばさない
  const bodyOf = (message: PanelMessage) => ({
    content: message.content,
    components: message.components,
    allowed_mentions: { parse: [] },
  })

  return {
    addRole: (userId, roleId, reason) => change('PUT', userId, roleId, reason),
    removeRole: (userId, roleId, reason) => change('DELETE', userId, roleId, reason),

    async postPanel(channelId, message) {
      const response = await panelRequest('POST', `/channels/${channelId}/messages`, {
        ...bodyOf(message),
        flags: 4096,
      })
      if (!response.ok) fail('POST', response.status)
      const created = (await response.json()) as { id?: string }
      if (!created.id) throw new DiscordError('discord_5xx')
      return created.id
    },

    async editPanel(channelId, messageId, message) {
      const response = await panelRequest(
        'PATCH',
        `/channels/${channelId}/messages/${messageId}`,
        bodyOf(message),
      )
      if (!response.ok) fail('PATCH', response.status)
    },

    async deletePanel(channelId, messageId) {
      const response = await panelRequest('DELETE', `/channels/${channelId}/messages/${messageId}`)
      // すでに消えているメッセージは、成功として扱う
      if (!response.ok && response.status !== 404) fail('DELETE', response.status)
    },
  }
}

/** 本物のクライアント。開発用のビルドで `DISCORD_MOCK=1` のときは、ログに出すだけの偽の実装。 */
export async function createRolesClient(config: AppConfig): Promise<RolesClient> {
  if (import.meta.env.DEV && config.discordMock) {
    return {
      addRole: async (userId, roleId) => {
        console.log(JSON.stringify({ event: 'mock.discord.role', op: 'add', userId, roleId }))
      },
      removeRole: async (userId, roleId) => {
        console.log(JSON.stringify({ event: 'mock.discord.role', op: 'remove', userId, roleId }))
      },
      postPanel: async (channelId) => {
        console.log(JSON.stringify({ event: 'mock.discord.panel', op: 'post', channelId }))
        return `98${Date.now()}`
      },
      editPanel: async (channelId, messageId) => {
        console.log(
          JSON.stringify({ event: 'mock.discord.panel', op: 'edit', channelId, messageId }),
        )
      },
      deletePanel: async (channelId, messageId) => {
        console.log(
          JSON.stringify({ event: 'mock.discord.panel', op: 'delete', channelId, messageId }),
        )
      },
    }
  }
  if (!config.botTokenRoles) {
    // トークンが未設定: 呼ばれたら、権限の失敗として扱う
    const unavailable = async () => {
      throw new DiscordError('discord_401')
    }
    return {
      addRole: unavailable,
      removeRole: unavailable,
      postPanel: unavailable,
      editPanel: unavailable,
      deletePanel: unavailable,
    }
  }
  return createRestRolesClient({ token: config.botTokenRoles, guildId: config.guildId })
}
