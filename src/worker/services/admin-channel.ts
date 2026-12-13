import { DiscordError } from '../discord/types'
import { log } from '../lib/log'
import type { Deps } from './deps'

/** 管理用チャンネルへの投稿。失敗しても、同期の結果には影響させない(メンションなし)。 */
export async function notifyAdmins(deps: Deps, content: string): Promise<void> {
  const channelId = deps.config.adminChannelId
  if (!channelId) return
  try {
    await deps.discord.postMessage(channelId, content)
  } catch (error) {
    log('discord.error', {
      method: 'POST',
      reason: error instanceof DiscordError ? error.reason : 'unknown',
    })
  }
}
