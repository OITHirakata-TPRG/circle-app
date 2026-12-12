// 権限の判定は、ここだけで行う(docs/06-internals.md の6章)。各APIに「GMか」「管理者か」を直接書かない。

import { DiscordError } from '../discord/types'
import { AppError } from '../lib/errors'
import type { Deps } from './deps'
import type { DbUser } from './sync-plan'

/** キャッシュ(`users.is_admin`)での判定。書き込みでは、`confirmAdminRole` で再確認する。 */
export function isAdmin(user: Pick<DbUser, 'isAdmin'>): boolean {
  return user.isAdmin
}

/** 一般向けAPIでは、対象のユーザーIDを、リクエストではなく、セッションから取る。本人だけが編集できる。 */
export function canEditSchedule(actor: Pick<DbUser, 'id'>, targetUserId: string): boolean {
  return actor.id === targetUserId
}

/** GMの変更は、管理者だけ。 */
export function canChangeGm(user: Pick<DbUser, 'isAdmin'>): boolean {
  return isAdmin(user)
}

/**
 * 管理者の書き込みは、実行のたびに、Discordでロールを再確認する(管理者ロールが外された場合に、即時に止める)。
 * 管理者でなくなっていれば false。Discordが失敗したら、拒否する(500)。
 */
export async function confirmAdminRole(
  deps: Deps,
  user: Pick<DbUser, 'discordId'>,
): Promise<boolean> {
  try {
    const member = await deps.discord.getMember(user.discordId)
    return member?.roles.includes(deps.config.adminRoleId) === true
  } catch (error) {
    if (error instanceof DiscordError) {
      throw new AppError(500, 'server_error', 'エラーが発生しました')
    }
    throw error
  }
}
