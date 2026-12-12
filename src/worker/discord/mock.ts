import { MOCK_MEMBERS, MOCK_ROLES } from '../dev/fixtures'
import type { DiscordClient } from './types'

/** 固定データを返す偽の実装(`DISCORD_MOCK=1`)。投稿は、ログに出すだけで、送らない。 */
export function createMockClient(): DiscordClient {
  return {
    listMembers: async () => structuredClone(MOCK_MEMBERS),
    getMember: async (userId) => {
      const found = MOCK_MEMBERS.find((member) => member.user.id === userId)
      return found ? structuredClone(found) : null
    },
    listRoles: async () => structuredClone(MOCK_ROLES),
    postMessage: async (channelId, content) => {
      console.log(JSON.stringify({ event: 'mock.discord.post', channelId, content }))
    },
  }
}
