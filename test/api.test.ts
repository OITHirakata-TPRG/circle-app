import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import app from '../src/worker/app'
import { MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { sanitizeNext } from '../src/worker/routes/auth'
import { loginWithDiscordId } from '../src/worker/services/auth'
import { createDeps } from '../src/worker/services/deps'
import { resetDb, testEnv } from './helpers'

const ORIGIN = 'http://localhost'
const ADMIN = MOCK_MEMBERS[0]!.user.id
const MEMBER = MOCK_MEMBERS[2]!.user.id

const testEnvironment = testEnv()

beforeEach(resetDb)

/** ログイン済みの Cookie を作る(本物のログインと同じ関数でセッションを発行する) */
async function cookieFor(discordId: string): Promise<string> {
  const deps = await createDeps(testEnvironment)
  const { token } = await loginWithDiscordId(deps, discordId, undefined)
  return `__Host-session=${token}`
}

function call(path: string, init: RequestInit & { cookie?: string; origin?: boolean } = {}) {
  const { cookie, origin = true, ...rest } = init
  const headers = new Headers(rest.headers)
  if (cookie) headers.set('Cookie', cookie)
  if (origin && rest.method && rest.method !== 'GET' && !headers.has('Origin')) {
    headers.set('Origin', ORIGIN)
  }
  return app.request(`${ORIGIN}${path}`, { ...rest, headers }, testEnvironment)
}

describe('共通', () => {
  it('未知の /api/* は、JSONの404。ヘッダーが付く', async () => {
    const res = await call('/api/nothing')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: '見つかりませんでした' },
    })
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  it('書き込みは、Originが自分のサイトと一致しなければ403', async () => {
    const res = await call('/api/auth/logout', { method: 'POST', origin: false })
    expect(res.status).toBe(403)
    const other = await call('/api/auth/logout', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    })
    expect(other.status).toBe(403)
  })

  it('本文が10KBを超えたら413(Content-Length があれば、読む前に弾く)', async () => {
    const body = JSON.stringify({ pad: 'x'.repeat(11 * 1024) })
    const res = await call('/api/circle/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': String(body.length) },
      body,
    })
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: { code: 'payload_too_large' } })
  })
})

describe('認証', () => {
  it('Cookieがない・形式が不正なら401', async () => {
    expect((await call('/api/me')).status).toBe(401)
    expect((await call('/api/me', { cookie: '__Host-session=short' })).status).toBe(401)
    // 形式は正しいが、存在しないセッション
    expect((await call('/api/me', { cookie: `__Host-session=${'a'.repeat(43)}` })).status).toBe(401)
  })

  it('/api/me: 自分の情報を返す(Discord IDは含めない)', async () => {
    const res = await call('/api/me', { cookie: await cookieFor(MEMBER) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toMatchObject({
      user: { displayName: '一般さん', rankLevel: 2, term: 24 },
      isAdmin: false,
      adminAlert: null,
      config: { termSuffix: '期' },
    })
    expect(JSON.stringify(body)).not.toContain(MEMBER)
  })

  it('/api/auth/login: stateをCookieに保存して、Discordの認可画面へ302(スコープは identify のみ)', async () => {
    const res = await call('/api/auth/login?next=/games')
    expect(res.status).toBe(302)
    const location = new URL(res.headers.get('Location')!)
    expect(location.origin + location.pathname).toBe('https://discord.com/oauth2/authorize')
    expect(location.searchParams.get('scope')).toBe('identify')
    expect(location.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/callback`)
    const cookie = res.headers.get('Set-Cookie')!
    expect(cookie).toMatch(/^__Host-oauth_state=/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/Secure/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//)
    expect(cookie).not.toMatch(/Domain=/i)
    expect(decodeURIComponent(cookie)).toContain(location.searchParams.get('state')!)
  })

  it('/api/auth/login: ログイン済みなら、/ へ302', async () => {
    const res = await call('/api/auth/login', { cookie: await cookieFor(MEMBER) })
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe('/')
  })

  it('/api/auth/callback: stateが不一致なら、Discordに問い合わせず、認証に失敗(auth)。Cookieを削除する', async () => {
    const login = await call('/api/auth/login')
    const stateCookie = login.headers.get('Set-Cookie')!.split(';')[0]!
    const res = await call('/api/auth/callback?code=x&state=wrong', { cookie: stateCookie })
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toBe('/login?error=auth')
    expect(res.headers.get('Set-Cookie')).toMatch(/__Host-oauth_state=;/)
  })

  it('/api/auth/callback: stateのCookieがなければ、auth', async () => {
    const res = await call('/api/auth/callback?code=x&state=y')
    expect(res.headers.get('Location')).toBe('/login?error=auth')
  })

  it('/api/auth/callback: 認可の拒否は、auth(stateが正しい場合)', async () => {
    const login = await call('/api/auth/login')
    const cookie = login.headers.get('Set-Cookie')!.split(';')[0]!
    const state = new URL(login.headers.get('Location')!).searchParams.get('state')!
    const res = await call(`/api/auth/callback?error=access_denied&state=${state}`, { cookie })
    expect(res.headers.get('Location')).toBe('/login?error=auth')
  })

  it('/api/auth/logout: 現在のセッションだけを削除する(204)', async () => {
    const first = await cookieFor(MEMBER)
    const second = await cookieFor(MEMBER)
    const res = await call('/api/auth/logout', { method: 'POST', cookie: first })
    expect(res.status).toBe(204)
    expect((await call('/api/me', { cookie: first })).status).toBe(401)
    expect((await call('/api/me', { cookie: second })).status).toBe(200)
  })

  it('資格を失った人(left_at あり)は、セッションがあっても401', async () => {
    const cookie = await cookieFor(MEMBER)
    await env.DB.prepare('UPDATE users SET left_at = 1 WHERE discord_id = ?1').bind(MEMBER).run()
    expect((await call('/api/me', { cookie })).status).toBe(401)
  })
})

describe('/api/users/options', () => {
  it('在籍中のユーザーの、最小限の情報だけを返す', async () => {
    const cookie = await cookieFor(MEMBER)
    await cookieFor(ADMIN)
    const res = await call('/api/users/options', { cookie })
    const body = (await res.json()) as { users: Record<string, unknown>[] }
    expect(body.users).toHaveLength(2)
    for (const user of body.users) {
      expect(Object.keys(user).sort()).toEqual([
        'avatarUrl',
        'displayName',
        'id',
        'rankLevel',
        'term',
      ])
    }
    expect((await call('/api/users/options')).status).toBe(401)
  })
})

describe('/api/circle/*(管理者のみ)', () => {
  it('管理者以外には、存在しないパスと同じ404(403ではない)', async () => {
    const cookie = await cookieFor(MEMBER)
    const get = await call('/api/circle/anything', { cookie })
    expect(get.status).toBe(404)
    const post = await call('/api/circle/sync', {
      method: 'POST',
      cookie,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    expect(post.status).toBe(404)
  })

  it('未ログインは401', async () => {
    expect((await call('/api/circle/sync', { method: 'POST' })).status).toBe(401)
  })

  const sync = (cookie: string, body: unknown) =>
    call('/api/circle/sync', {
      method: 'POST',
      cookie,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  it('同期: ドライランは何も変更せず、実行すると反映し、1分以内の再実行はクールダウン(429)', async () => {
    const cookie = await cookieFor(ADMIN)
    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()

    const dry = await sync(cookie, { dryRun: true })
    expect(dry.status).toBe(200)
    expect(await dry.json()).toMatchObject({ dryRun: true, counts: { created: 3 } })
    const after = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    expect(after?.n).toBe(before?.n)

    const real = await sync(cookie, {})
    expect(real.status).toBe(200)
    expect(await real.json()).toMatchObject({ dryRun: false, counts: { created: 3 } })

    const again = await sync(cookie, {})
    expect(again.status).toBe(429)
    expect(again.headers.get('Retry-After')).toBeTruthy()
    expect(await again.json()).toMatchObject({ error: { code: 'cooldown' } })
  })

  it('同期: 未知のキーは400(validation_error)', async () => {
    const cookie = await cookieFor(ADMIN)
    const res = await sync(cookie, { dryRun: true, extra: 1 })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'validation_error' } })
  })
})

describe('sanitizeNext', () => {
  it.each([
    ['/games', '/games'],
    ['/games/1?session=new', '/games/1?session=new'],
    [undefined, '/'],
    ['', '/'],
    ['https://evil.example', '/'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['games', '/'],
    ['/a\nb', '/'],
    [`/${'a'.repeat(300)}`, '/'],
  ])('%s → %s', (input, expected) => {
    expect(sanitizeNext(input)).toBe(expected)
  })
})
