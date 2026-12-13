// ロール付与Botの、ロールの付与・解除(docs/05-bots.md の4.2)。ボタンの押下には、2.5秒以内に応えるので、タイムアウトは短い。

import type { AppConfig } from '../env'
import { log } from '../lib/log'
import { DiscordError, type DiscordReason, type RolesClient } from './types'

const API = 'https://discord.com/api/v10'
const TIMEOUT_MS = 2500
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
  return {
    addRole: (userId, roleId, reason) => change('PUT', userId, roleId, reason),
    removeRole: (userId, roleId, reason) => change('DELETE', userId, roleId, reason),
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
    }
  }
  if (!config.botTokenRoles) {
    // トークンが未設定: 呼ばれたら、権限の失敗として扱う
    const unavailable = async () => {
      throw new DiscordError('discord_401')
    }
    return { addRole: unavailable, removeRole: unavailable }
  }
  return createRestRolesClient({ token: config.botTokenRoles, guildId: config.guildId })
}
