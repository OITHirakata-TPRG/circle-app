import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { findUserBySession } from '../src/worker/db/users'
import { MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { sha256Hex } from '../src/worker/lib/crypto'
import {
  AuthFailure,
  loginErrorOf,
  loginWithDiscordId,
  sessionIdOf,
} from '../src/worker/services/auth'
import { failingDiscord, makeDeps, NOW, resetDb, testDiscord } from './helpers'

const MEMBER = '800000000000000003' // 階級2、24期
const ADMIN = '800000000000000001' // 管理者(階級なし)
const NO_RANK = '800000000000000005' // 階級なし、25期のみ
const BOT = '800000000000000006'

beforeEach(resetDb)

async function expectFailure(promise: Promise<unknown>, reason: string) {
  await expect(promise).rejects.toMatchObject({ name: 'AuthFailure', reason })
}

describe('loginWithDiscordId', () => {
  it('資格のある人は、ログインでき、トークンのハッシュだけがDBに入る', async () => {
    const deps = makeDeps(testDiscord().client)
    const { token } = await loginWithDiscordId(deps, MEMBER, undefined)
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)

    const user = await findUserBySession(env.DB, await sha256Hex(token), NOW)
    expect(user).toMatchObject({ discordId: MEMBER, rankLevel: 2, term: 24, isAdmin: false })
    // 生のトークンは、保存しない
    const raw = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE id = ?1')
      .bind(token)
      .first<{ n: number }>()
    expect(raw?.n).toBe(0)
  })

  it('管理者ロールだけの人は、階級なしでもログインできる', async () => {
    const deps = makeDeps(testDiscord().client)
    const { token } = await loginWithDiscordId(deps, ADMIN, undefined)
    expect(await findUserBySession(env.DB, await sha256Hex(token), NOW)).toMatchObject({
      rankLevel: null,
      isAdmin: true,
    })
  })

  it('表示名は、ニックネーム > グローバル表示名 の順', async () => {
    const deps = makeDeps(testDiscord().client)
    const gm = MOCK_MEMBERS[1]!.user.id
    const { token } = await loginWithDiscordId(deps, gm, undefined)
    expect((await findUserBySession(env.DB, await sha256Hex(token), NOW))?.displayName).toBe(
      'GM太郎',
    )
  })

  it('ログインのたびに新しいセッションを発行し、Cookieの古いセッションを削除する', async () => {
    const deps = makeDeps(testDiscord().client)
    const first = await loginWithDiscordId(deps, MEMBER, undefined)
    const second = await loginWithDiscordId(deps, MEMBER, first.token)
    expect(second.token).not.toBe(first.token)
    expect(await findUserBySession(env.DB, await sha256Hex(first.token), NOW)).toBeNull()
    expect(await findUserBySession(env.DB, await sha256Hex(second.token), NOW)).not.toBeNull()
  })

  it.each([
    ['階級がない(期のロールだけ)', NO_RANK, 'no_rank_role'],
    ['Botアカウント', BOT, 'no_rank_role'],
    ['サーバーのメンバーでない', '123', 'not_member'],
  ])('%s → 失敗し、ユーザーの行を作らない', async (_name, discordId, reason) => {
    const deps = makeDeps(testDiscord().client)
    await expectFailure(loginWithDiscordId(deps, discordId, undefined), reason)
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    expect(count?.n).toBe(0)
  })

  it('すでにいる人が、資格を失っていたら、left_at を設定し、セッションを削除する', async () => {
    const deps = makeDeps(testDiscord().client)
    const { token } = await loginWithDiscordId(deps, MEMBER, undefined)
    // 階級ロールが外れたメンバーに差し替える
    const stripped = testDiscord({
      getMember: async () => ({ user: { id: MEMBER, username: 'member' }, roles: [] }),
    })
    await expectFailure(
      loginWithDiscordId(makeDeps(stripped.client), MEMBER, undefined),
      'no_rank_role',
    )
    const row = await env.DB.prepare('SELECT left_at FROM users WHERE discord_id = ?1')
      .bind(MEMBER)
      .first<{ left_at: number }>()
    expect(row?.left_at).toBe(NOW)
    expect(await findUserBySession(env.DB, await sha256Hex(token), NOW)).toBeNull()
  })

  it('Discordの障害は、discord_api_error(画面には「エラーが発生しました」)', async () => {
    await expectFailure(
      loginWithDiscordId(makeDeps(failingDiscord().client), MEMBER, undefined),
      'discord_api_error',
    )
  })
})

describe('画面に出す種類(2種類だけ)', () => {
  it.each([
    ['not_member', 'auth'],
    ['no_rank_role', 'auth'],
    ['state_mismatch', 'auth'],
    ['code_invalid', 'auth'],
    ['access_denied', 'auth'],
    ['token_exchange_failed', 'server'],
    ['discord_api_error', 'server'],
    ['db_error', 'server'],
    ['unknown', 'server'],
  ] as const)('%s → %s', (reason, kind) => {
    expect(loginErrorOf(reason)).toBe(kind)
    expect(new AuthFailure(reason).reason).toBe(reason)
  })
})

describe('sessionIdOf', () => {
  it('形式が不正なトークンは、DBに触れる前に弾く(null)', async () => {
    expect(await sessionIdOf(undefined)).toBeNull()
    expect(await sessionIdOf('short')).toBeNull()
    expect(await sessionIdOf('a'.repeat(43))).toBe(await sha256Hex('a'.repeat(43)))
  })
})
