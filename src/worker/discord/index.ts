import type { AppConfig } from '../env'
import { createRestClient } from './rest'
import type { DiscordClient } from './types'

/** 本物のクライアント。開発用のビルドで `DISCORD_MOCK=1` のときだけ、モックに差し替える。 */
export async function createDiscordClient(config: AppConfig): Promise<DiscordClient> {
  if (import.meta.env.DEV && config.discordMock) {
    const { createMockClient } = await import('./mock')
    return createMockClient()
  }
  return createRestClient({
    token: config.botTokenMain,
    guildId: config.guildId,
    forumChannelId: config.forumChannelId,
  })
}
