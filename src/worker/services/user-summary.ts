import { avatarUrl } from '../../shared/avatar'
import type { UserSummary } from '../../shared/types'
import type { DbUser } from './sync-plan'

/** 画面に返す、ユーザーの最小限の情報(Discord ID、`left_at` などは含めない)。 */
export function toUserSummary(user: DbUser): UserSummary {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: avatarUrl(user.discordId, user.avatar),
    rankLevel: user.rankLevel,
    term: user.term,
  }
}
