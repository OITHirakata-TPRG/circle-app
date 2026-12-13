import type { ForumThread } from '../../shared/types'
import { listGamesByNotifyChannels } from '../db/games'
import type { DiscordThread } from '../discord/types'
import { errors } from '../lib/errors'
import type { Deps } from './deps'

/** 通知先にできるスレッドか: 対象のフォーラム配下で、対象のタグが付いていて、ロックされていない。 */
function isSelectable(deps: Deps, thread: DiscordThread): boolean {
  const { forumChannelId, forumTagIds } = deps.config
  if (!forumChannelId || thread.parentId !== forumChannelId || thread.locked) return false
  return forumTagIds.length === 0 || thread.tagIds.some((tag) => forumTagIds.includes(tag))
}

/** 通知先の候補(5.10)。呼び出しのたびに、Discordから取得する。 */
export async function listForumThreads(deps: Deps): Promise<ForumThread[]> {
  if (!deps.config.forumChannelId) return []
  const threads = (await deps.discord.listForumThreads()).filter((thread) =>
    isSelectable(deps, thread),
  )
  const linked = await listGamesByNotifyChannels(
    deps.db,
    threads.map((thread) => thread.id),
  )
  return threads.map((thread) => ({
    id: thread.id,
    name: thread.name,
    archived: thread.archived,
    linkedGames: linked
      .filter((game) => game.channelId === thread.id)
      .map(({ id, name, status }) => ({ id, name, status })),
  }))
}

/** 通知先に指定されたスレッドを、Discordで確認する(5.2)。違反は `invalid_notify_channel`。 */
export async function assertNotifyChannel(deps: Deps, channelId: string): Promise<void> {
  if (!(await isNotifyChannel(deps, channelId))) throw errors.invalidNotifyChannel()
}

/** 通知先にできるスレッドか(例外にしない版。Botの `/table` で、実行したチャンネルを確かめる)。 */
export async function isNotifyChannel(deps: Deps, channelId: string): Promise<boolean> {
  const thread = await deps.discord.getThread(channelId)
  return thread !== null && isSelectable(deps, thread)
}
