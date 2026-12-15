import { env } from 'cloudflare:workers'
import { createMockClient } from '../src/worker/discord/mock'
import {
  DiscordError,
  type DiscordClient,
  type PanelMessage,
  type RolesClient,
} from '../src/worker/discord/types'
import {
  MOCK_ADMIN_ROLE_ID,
  MOCK_ENV,
  MOCK_FORUM_ID,
  MOCK_FORUM_TAG_ID,
  MOCK_GUILD_ID,
} from '../src/worker/dev/fixtures'
import type { AppConfig } from '../src/worker/env'
import type { Deps } from '../src/worker/services/deps'

export const NOW = 1_800_000_000
export const DAY = 86_400
export const ADMIN_CHANNEL_ID = '999'

export function testConfig(patch: Partial<AppConfig> = {}): AppConfig {
  return {
    guildId: MOCK_GUILD_ID,
    appIdMain: '1',
    publicKeys: {},
    clientSecret: 'secret',
    botTokenMain: 'token',
    botTokenRoles: 'roles-token',
    adminRoleId: MOCK_ADMIN_ROLE_ID,
    adminChannelId: ADMIN_CHANNEL_ID,
    forumChannelId: MOCK_FORUM_ID,
    forumTagIds: [MOCK_FORUM_TAG_ID],
    rankRoleMap: JSON.parse(MOCK_ENV.RANK_ROLE_MAP!) as Record<string, number>,
    termPrefix: '',
    termSuffix: '期',
    termRoleMap: undefined,
    allowedCountries: [],
    nodeEolEnforce: true,
    rolesBotEnabled: true,
    diceBotEnabled: true,
    devLogin: false,
    devNow: undefined,
    discordMock: false,
    ...patch,
  }
}

/** モックのクライアントに、投稿の記録と、差し替えを足したもの */
export function testDiscord(overrides: Partial<DiscordClient> = {}) {
  const posts: { channelId: string; content: string; mentionUserIds?: string[] }[] = []
  const edits: string[] = []
  const client: DiscordClient = {
    ...createMockClient(),
    editOriginalResponse: async (_applicationId, _token, content) => {
      edits.push(content)
    },
    postMessage: async (channelId, content, mentionUserIds) => {
      posts.push({ channelId, content, mentionUserIds })
    },
    ...overrides,
  }
  return { client, posts, edits }
}

/** ロールの付与・解除を記録するクライアント */
export function testRoles(fail?: DiscordError) {
  const calls: { op: 'add' | 'remove'; userId: string; roleId: string; reason: string }[] = []
  const panels: {
    op: 'post' | 'edit' | 'delete'
    channelId: string
    messageId?: string
    message?: PanelMessage
  }[] = []
  let nextMessage = 1
  const client: RolesClient = {
    postPanel: async (channelId, message) => {
      if (fail) throw fail
      const messageId = `msg-${nextMessage++}`
      panels.push({ op: 'post', channelId, messageId, message })
      return messageId
    },
    editPanel: async (channelId, messageId, message) => {
      if (fail) throw fail
      panels.push({ op: 'edit', channelId, messageId, message })
    },
    deletePanel: async (channelId, messageId) => {
      if (fail) throw fail
      panels.push({ op: 'delete', channelId, messageId })
    },
    addRole: async (userId, roleId, reason) => {
      if (fail) throw fail
      calls.push({ op: 'add', userId, roleId, reason })
    },
    removeRole: async (userId, roleId, reason) => {
      if (fail) throw fail
      calls.push({ op: 'remove', userId, roleId, reason })
    },
  }
  return { client, calls, panels }
}

export function failingDiscord(reason: 'discord_429' | 'discord_5xx' = 'discord_5xx') {
  const fail = async () => {
    throw new DiscordError(reason)
  }
  return testDiscord({ listMembers: fail, getMember: fail, listRoles: fail })
}

export function makeDeps(discord: DiscordClient, patch: Partial<Deps> = {}): Deps {
  return {
    db: env.DB,
    discord,
    roles: testRoles().client,
    config: testConfig(),
    now: NOW,
    ...patch,
  }
}

export async function resetDb(): Promise<void> {
  await env.DB.batch([
    // 卓は、ユーザーを消しても残る(GMが NULL になるだけ)ので、先に消す
    env.DB.prepare('DELETE FROM games'),
    env.DB.prepare('DELETE FROM users'),
    env.DB.prepare('DELETE FROM audit_logs'),
    env.DB.prepare('DELETE FROM role_panels'),
    env.DB.prepare('DELETE FROM dice_user_settings'),
  ])
}

/** モックのDiscordで動く、テスト用の環境(設定の値は、モックの固定データが補う) */
export function testEnv(vars: Record<string, string> = {}): Env {
  // `Object.assign` だと、共有の `env`(プロトタイプ)に書き込まれて、ほかのテストに漏れる。
  // 自分のプロパティとして定義する。
  const target = Object.create(env) as object
  const values = {
    DISCORD_MOCK: '1',
    DEV_LOGIN: '1',
    ADMIN_CHANNEL_ID: ADMIN_CHANNEL_ID,
    ...vars,
  }
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(target, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return target as unknown as Env
}
