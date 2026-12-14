import { MOCK_FORUM_ID, MOCK_MEMBERS, MOCK_ROLES, MOCK_THREADS } from '../dev/fixtures'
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
    postMessage: async (channelId, content, mentionUserIds) => {
      console.log(
        JSON.stringify({
          event: 'mock.discord.post',
          channelId,
          content,
          mentions: mentionUserIds,
        }),
      )
    },
    editOriginalResponse: async (_applicationId, _token, content) => {
      console.log(JSON.stringify({ event: 'mock.discord.edit', content }))
    },
    listForumThreads: async () =>
      structuredClone(MOCK_THREADS.filter((thread) => thread.parentId === MOCK_FORUM_ID)),
    listEmojis: async () => [{ id: '960000000000000001', name: 'mock_emoji', animated: false }],
    listTextChannels: async () => [
      { id: '970000000000000001', name: '雑談' },
      { id: '970000000000000002', name: 'ロール付与' },
    ],
    getThread: async (threadId) => {
      const found = MOCK_THREADS.find((thread) => thread.id === threadId)
      return found ? structuredClone(found) : null
    },
  }
}
