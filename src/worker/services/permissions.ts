// 権限の判定は、ここだけで行う(docs/06-internals.md の6章)。各APIに「GMか」「管理者か」を直接書かない。

import { DiscordError } from '../discord/types'
import { AppError, errors } from '../lib/errors'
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
  // Discordからの操作は、署名つきのリクエストのロールで判定済み(再確認のAPIは呼ばない)
  if (deps.source === 'discord') return true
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

type GameRef = { gmUserId: string | null }

export function isGm(user: Pick<DbUser, 'id'>, game: GameRef): boolean {
  return game.gmUserId !== null && game.gmUserId === user.id
}

/** 卓の編集・メンバー・回の管理・削除ができるか(画面のボタンの表示用。実際の確認は、`authorizeGameManage`)。 */
export function canManageGame(user: Pick<DbUser, 'id' | 'isAdmin'>, game: GameRef): boolean {
  return isGm(user, game) || isAdmin(user)
}

/**
 * 卓の書き込みの認可。GMなら通す。管理者は、Discordでロールを再確認してから通す。それ以外は、403。
 * 戻り値の `byAdmin` は、管理者の権限で実行したか(GMでない管理者。操作ログの `by_admin`)。
 */
export async function authorizeGameManage(
  deps: Deps,
  user: Pick<DbUser, 'id' | 'isAdmin' | 'discordId'>,
  game: GameRef,
): Promise<{ byAdmin: boolean }> {
  if (isGm(user, game)) return { byAdmin: false }
  if (isAdmin(user) && (await confirmAdminRole(deps, user))) return { byAdmin: true }
  throw errors.forbidden()
}

/** 管理者だけの書き込み(GMの変更など)。ロールを再確認する。 */
export async function authorizeAdmin(
  deps: Deps,
  user: Pick<DbUser, 'isAdmin' | 'discordId'>,
): Promise<void> {
  if (isAdmin(user) && (await confirmAdminRole(deps, user))) return
  throw errors.forbidden()
}
