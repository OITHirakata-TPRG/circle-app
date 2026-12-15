// ログイン(docs/06-internals.md の5章)。入口(routes)は薄く、判定と書き込みは、ここに集める。

import type { LoginError } from '../../shared/types'
import { findPasswordIdentity } from '../db/identities'
import { findUserByDiscordId, markUserLeft, writeLogin } from '../db/users'
import { DiscordError } from '../discord/types'
import { randomToken, sha256Hex, TOKEN_PATTERN } from '../lib/crypto'
import { newId } from '../lib/ids'
import { DUMMY_HASH, verifyPassword } from '../lib/password'
import { log } from '../lib/log'
import type { Deps } from './deps'
import { buildTermByRoleId, displayNameOf, judgeEligibility } from './eligibility'
import type { EligibleMember } from './sync-plan'

/** ログインの有効期間(30日の固定。延長しない) */
export const SESSION_SECONDS = 30 * 24 * 60 * 60

/** ログにだけ残す理由コード(docs/06-internals.md の5.2) */
export type AuthFailureReason =
  | 'not_member'
  | 'no_rank_role'
  | 'state_mismatch'
  | 'code_invalid'
  | 'access_denied'
  | 'token_exchange_failed'
  | 'invalid_credentials'
  | 'discord_api_error'
  | 'db_error'
  | 'unknown'

const AUTH_REASONS: ReadonlySet<AuthFailureReason> = new Set([
  'not_member',
  'no_rank_role',
  'state_mismatch',
  'code_invalid',
  'access_denied',
  'invalid_credentials',
])

export class AuthFailure extends Error {
  constructor(
    readonly reason: AuthFailureReason,
    readonly discordId?: string,
  ) {
    super(reason)
    this.name = 'AuthFailure'
  }
}

/** 画面に出す種類。理由は出さず、2種類だけにする。 */
export function loginErrorOf(reason: AuthFailureReason): LoginError {
  return AUTH_REASONS.has(reason) ? 'auth' : 'server'
}

/** セッションのトークンの形式が正しいときだけ、ハッシュ(DBのID)にする。 */
export async function sessionIdOf(token: string | undefined): Promise<string | null> {
  if (!token || !TOKEN_PATTERN.test(token)) return null
  return sha256Hex(token)
}

/**
 * Discordのユーザーが、サイトを使えるかを確かめ(5.1の5〜6)、使えるならログインさせる(7〜8)。
 * 失敗は、`AuthFailure` の例外にする。トークンを返す(Cookieに入れる値。DBには、ハッシュだけを保存する)。
 */
export async function loginWithDiscordId(
  deps: Deps,
  discordId: string,
  oldSessionToken: string | undefined,
): Promise<{ token: string; userId: string }> {
  const { db, discord, config, now } = deps
  try {
    const [existing, member, roles] = await Promise.all([
      findUserByDiscordId(db, discordId),
      discord.getMember(discordId),
      discord.listRoles(),
    ])

    const termByRoleId = buildTermByRoleId(roles, {
      prefix: config.termPrefix,
      suffix: config.termSuffix,
      termRoleMap: config.termRoleMap,
    })
    const judged = member
      ? judgeEligibility(
          { roles: member.roles, isBot: member.user.bot === true },
          { adminRoleId: config.adminRoleId, rankRoleMap: config.rankRoleMap, termByRoleId },
        )
      : null

    if (!member || !judged || !judged.eligible) {
      // すでに在籍中の人が資格を失っていたら、同期と同じ扱い(`left_at` を設定し、セッションを削除する)
      if (existing && existing.leftAt === null) await markUserLeft(db, existing.id, now)
      throw new AuthFailure(member ? 'no_rank_role' : 'not_member', discordId)
    }
    if (judged.warnings.length > 0) {
      log('sync.warn', { discordId, warnings: judged.warnings.join(',') })
    }

    const eligible: EligibleMember = {
      discordId,
      displayName: displayNameOf(member),
      avatar: member.user.avatar ?? null,
      rankLevel: judged.rankLevel,
      term: judged.term,
      isAdmin: judged.isAdmin,
    }

    // ログインのたびに、新しいセッションIDを発行する。Cookieに古いセッションがあれば、削除する
    const token = randomToken()
    const userId = await writeLogin(db, {
      userId: existing?.id ?? newId(),
      identityId: newId(),
      member: eligible,
      sessionId: await sha256Hex(token),
      oldSessionId: await sessionIdOf(oldSessionToken),
      now,
      expiresAt: now + SESSION_SECONDS,
    }).catch(() => {
      throw new AuthFailure('db_error', discordId)
    })
    return { token, userId }
  } catch (error) {
    if (error instanceof AuthFailure) throw error
    throw new AuthFailure(
      error instanceof DiscordError ? 'discord_api_error' : 'unknown',
      discordId,
    )
  }
}

/** ログインIDの形式(3〜32文字の、半角英数字と `-` `_`)。保存するときは、小文字にそろえる。 */
export const LOGIN_ID_PATTERN = /^[A-Za-z0-9_-]{3,32}$/

/**
 * ID/Passでのログイン(docs/06-internals.md の5.5)。
 * パスワードを確かめたら、Discordのログインと同じ関数で、利用資格を確認して、セッションを発行する。
 * IDが存在しないときも、ダミーのハッシュを計算して、時間をそろえる。失敗の理由は、画面には出さない。
 */
export async function loginWithPassword(
  deps: Deps,
  loginId: string,
  password: string,
  oldSessionToken: string | undefined,
): Promise<{ token: string; userId: string }> {
  const identity = LOGIN_ID_PATTERN.test(loginId)
    ? await findPasswordIdentity(deps.db, loginId.toLowerCase()).catch(() => {
        throw new AuthFailure('db_error')
      })
    : null
  const ok = await verifyPassword(password, identity?.secretHash ?? DUMMY_HASH)
  if (!identity || !ok) throw new AuthFailure('invalid_credentials', identity?.discordId)
  return loginWithDiscordId(deps, identity.discordId, oldSessionToken)
}
