import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import app from '../src/worker/app'
import { MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { listAuditLogs } from '../src/worker/db/admin'
import { DUMMY_HASH, hashPassword, verifyPassword } from '../src/worker/lib/password'
import { loginWithDiscordId, loginWithPassword } from '../src/worker/services/auth'
import { createDeps } from '../src/worker/services/deps'
import { makeDeps, resetDb, testConfig, testDiscord, testEnv } from './helpers'

const ADMIN = MOCK_MEMBERS[0]!.user.id
const MEMBER = MOCK_MEMBERS[2]!.user.id
const PASSWORD = 'correct horse battery'

const environment = testEnv()
beforeEach(resetDb)

async function discordCookie(discordId: string) {
  const deps = await createDeps(environment)
  const { token } = await loginWithDiscordId(deps, discordId, undefined)
  return `__Host-session=${token}`
}

function call(
  path: string,
  init: Omit<RequestInit, 'body'> & { cookie?: string; body?: unknown } = {},
) {
  const { cookie, body, ...rest } = init
  const headers = new Headers(rest.headers)
  if (cookie) headers.set('Cookie', cookie)
  if (rest.method && rest.method !== 'GET') headers.set('Origin', 'http://localhost')
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  return app.request(
    `http://localhost${path}`,
    { ...rest, headers, body: body === undefined ? undefined : JSON.stringify(body) },
    environment,
  )
}

const setPassword = (cookie: string, loginId = 'Alice_01', password = PASSWORD) =>
  call('/api/me/password', { method: 'PUT', cookie, body: { loginId, password } })
const login = (loginId: string, password: string) =>
  call('/api/auth/password', { method: 'POST', body: { loginId, password } })

describe('ハッシュ', () => {
  it('同じパスワードでも、毎回違う値。正しいものだけが一致する', async () => {
    const a = await hashPassword(PASSWORD)
    const b = await hashPassword(PASSWORD)
    expect(a).not.toBe(b)
    expect(a).toMatch(/^pbkdf2-sha256\$10000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/)
    expect(await verifyPassword(PASSWORD, a)).toBe(true)
    expect(await verifyPassword(`${PASSWORD}x`, a)).toBe(false)
  })

  it('形式が不正・反復回数が上限超えの保存値は、一致しない。ダミーも一致しない', async () => {
    for (const stored of [
      '',
      'x',
      'pbkdf2-sha256$0$AA==$AA==',
      'pbkdf2-sha256$100001$AA==$AA==',
      'md5$1$a$b',
    ]) {
      expect(await verifyPassword(PASSWORD, stored)).toBe(false)
    }
    expect(await verifyPassword(PASSWORD, DUMMY_HASH)).toBe(false)
  })
})

describe('設定', () => {
  it('設定すると、IDは小文字で保存され、ハッシュだけが残る(パスワードは残らない)', async () => {
    const cookie = await discordCookie(MEMBER)
    expect((await call('/api/me/password', { cookie })).status).toBe(200)
    expect(await (await call('/api/me/password', { cookie })).json()).toEqual({ loginId: null })

    expect((await setPassword(cookie)).status).toBe(204)
    expect(await (await call('/api/me/password', { cookie })).json()).toEqual({
      loginId: 'alice_01',
    })
    const row = await env.DB.prepare(
      `SELECT provider_key, secret_hash FROM auth_identities WHERE provider = 'password'`,
    ).first<{ provider_key: string; secret_hash: string }>()
    expect(row?.provider_key).toBe('alice_01')
    expect(row?.secret_hash).toMatch(/^pbkdf2-sha256\$/)
    expect(row?.secret_hash).not.toContain(PASSWORD)

    // 変更: 同じユーザーは、IDもパスワードも変えられる(行は1つのまま)
    expect((await setPassword(cookie, 'bob-02', 'another long password')).status).toBe(204)
    const count = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM auth_identities WHERE provider = 'password'`,
    ).first<{ n: number }>()
    expect(count?.n).toBe(1)
    expect((await login('alice_01', PASSWORD)).status).toBe(401)
    expect((await login('bob-02', 'another long password')).status).toBe(204)
  })

  it('入力の検証: 短い・長い・ID の形式・ID と同じパスワード・余計な項目は400', async () => {
    const cookie = await discordCookie(MEMBER)
    const bad: [string, string][] = [
      ['alice', 'short'],
      ['alice', 'x'.repeat(129)],
      ['al', PASSWORD],
      ['ali ce', PASSWORD],
      ['日本語のID', PASSWORD],
      ['same-as-password', 'SAME-AS-PASSWORD'],
    ]
    for (const [loginId, password] of bad) {
      expect((await setPassword(cookie, loginId, password)).status).toBe(400)
    }
    const extra = await call('/api/me/password', {
      method: 'PUT',
      cookie,
      body: { loginId: 'alice', password: PASSWORD, admin: true },
    })
    expect(extra.status).toBe(400)
  })

  it('他のユーザーが使っているIDは、409(大文字小文字は区別しない)', async () => {
    const first = await discordCookie(MEMBER)
    const second = await discordCookie(ADMIN)
    expect((await setPassword(first, 'taken-id')).status).toBe(204)
    const res = await setPassword(second, 'TAKEN-ID')
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: { code: 'login_id_taken' } })
  })

  it('解除すると、ログインできなくなる。未設定なら404。操作ログに残る(パスワードは含まない)', async () => {
    const cookie = await discordCookie(MEMBER)
    expect((await call('/api/me/password', { method: 'DELETE', cookie })).status).toBe(404)
    await setPassword(cookie)
    expect((await login('alice_01', PASSWORD)).status).toBe(204)
    expect((await call('/api/me/password', { method: 'DELETE', cookie })).status).toBe(204)
    expect((await login('alice_01', PASSWORD)).status).toBe(401)

    const logs = await listAuditLogs(env.DB, {
      limit: 10,
      before: null,
      actorId: null,
      action: null,
      from: null,
      to: null,
    })
    expect(logs.map((row) => row.action).sort()).toEqual([
      'user.password.remove',
      'user.password.set',
    ])
    expect(JSON.stringify(logs)).not.toContain(PASSWORD)
  })

  it('未ログインは401', async () => {
    expect((await call('/api/me/password')).status).toBe(401)
    expect(
      (
        await call('/api/me/password', {
          method: 'PUT',
          body: { loginId: 'abc', password: PASSWORD },
        })
      ).status,
    ).toBe(401)
  })
})

describe('ログイン', () => {
  it('正しいID(大文字小文字は区別しない)とパスワードで、セッションが発行され、使える', async () => {
    await setPassword(await discordCookie(MEMBER))
    const res = await login('ALICE_01', PASSWORD)
    expect(res.status).toBe(204)
    const cookie = res.headers.get('Set-Cookie')!
    expect(cookie).toMatch(/^__Host-session=/)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    const me = await call('/api/me', { cookie: cookie.split(';')[0]! })
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({ user: { displayName: '一般さん' } })
  })

  it('間違い・存在しないID・形式が不正は、すべて同じ401(認証に失敗しました)', async () => {
    await setPassword(await discordCookie(MEMBER))
    const bodies: string[] = []
    for (const [id, pw] of [
      ['alice_01', 'wrong password!!'],
      ['nobody-here', PASSWORD],
      ['a b', PASSWORD],
      ['', ''],
    ] as const) {
      const res = await login(id, pw)
      expect(res.status).toBe(401)
      expect(res.headers.get('Set-Cookie')).toBeNull()
      bodies.push(JSON.stringify(await res.json()))
    }
    expect(new Set(bodies).size).toBe(1)
    expect(bodies[0]).toContain('login_failed')
  })

  it('パスワードが正しくても、Discordで利用資格がなければ、ログインできない(セッションも作らない)', async () => {
    await setPassword(await discordCookie(MEMBER))
    const noRank = testDiscord({
      getMember: async (id) => ({ user: { id, username: 'x' }, roles: [] }),
    })
    const deps = makeDeps(noRank.client, { config: testConfig() })
    await expect(loginWithPassword(deps, 'alice_01', PASSWORD, undefined)).rejects.toMatchObject({
      reason: 'no_rank_role',
    })
    const sessions = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_sessions').first<{
      n: number
    }>()
    // 資格を失った人は、Discordのログインと同じく、全セッションが削除される(新しいセッションも作らない)
    expect(sessions?.n).toBe(0)
  })

  it('不正な本文は400。大きすぎる値も400', async () => {
    expect(
      (await call('/api/auth/password', { method: 'POST', body: { loginId: 'a' } })).status,
    ).toBe(400)
    expect((await login('a'.repeat(65), PASSWORD)).status).toBe(400)
  })
})
