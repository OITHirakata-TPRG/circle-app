// Botのコマンドを使った人(docs/05-bots.md の2.2)。ロールは、リクエストの値で判定する(Discord APIを呼ばない)。

import { findUserByDiscordId, upsertBotUser } from '../db/users'
import { newId } from '../lib/ids'
import type { InteractionMember, InteractionUser } from '../interactions/types'
import type { Deps } from './deps'
import { displayNameOf, judgeEligibility } from './eligibility'
import type { DbUser } from './sync-plan'

/**
 * 実行者を、`users` の行にする。利用資格がなければ null。
 * 行がない(または `left_at` がある)人は、資格があれば、行を作る(期は、分からないので `NULL`。次の同期かログインで更新される)。
 * 管理者かどうかは、DBの値ではなく、このリクエストのロールで決める。
 */
export async function resolveActor(
  deps: Deps,
  member: InteractionMember | undefined,
): Promise<DbUser | null> {
  if (!member || member.user.bot) return null
  const { config, db, now } = deps
  const judged = judgeEligibility(
    { roles: member.roles },
    {
      adminRoleId: config.adminRoleId,
      rankRoleMap: config.rankRoleMap,
      termByRoleId: config.termRoleMap ?? {},
    },
  )
  if (!judged.eligible) return null

  const existing = await findUserByDiscordId(db, member.user.id)
  if (existing && existing.leftAt === null) {
    return { ...existing, rankLevel: judged.rankLevel, isAdmin: judged.isAdmin }
  }

  await upsertBotUser(db, {
    userId: existing?.id ?? newId(),
    identityId: newId(),
    member: {
      discordId: member.user.id,
      displayName: displayNameOf(member),
      avatar: member.user.avatar ?? null,
      rankLevel: judged.rankLevel,
      term: existing?.term ?? null,
      isAdmin: judged.isAdmin,
    },
    now,
  })
  return findUserByDiscordId(db, member.user.id)
}

export type ResolvedUsers = {
  users?: Record<string, InteractionUser>
  members?: Record<string, { nick?: string | null; roles: string[] }>
}

/**
 * コマンドで指定された人(`resolved` に、ロールが含まれる)を、`users` の行にする。
 * 利用資格のない人(階級ロールがない、Bot、サーバーのメンバーでない)は、`rejected` に、表示名を入れる。行は作らない。
 */
export async function resolveMentionedUsers(
  deps: Deps,
  discordIds: string[],
  resolved: ResolvedUsers | undefined,
): Promise<{ users: DbUser[]; rejected: string[] }> {
  const users: DbUser[] = []
  const rejected: string[] = []
  for (const discordId of new Set(discordIds)) {
    const user = resolved?.users?.[discordId]
    const member = resolved?.members?.[discordId]
    const found = user && member ? await resolveActor(deps, { user, ...member }) : null
    if (found) users.push(found)
    else rejected.push(user ? displayNameOf({ nick: member?.nick, user }) : discordId)
  }
  return { users, rejected }
}
