import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import app from '../src/worker/app'
import { MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { resetDb, testEnv } from './helpers'

const MEMBER = MOCK_MEMBERS[2]!.user.id
const NO_RANK = MOCK_MEMBERS[4]!.user.id

beforeEach(resetDb)

function dev(path: string, options: { host?: string; env?: Env; body?: unknown } = {}) {
  const origin = `http://${options.host ?? 'localhost'}`
  const init: RequestInit = options.body
    ? {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(options.body),
      }
    : {}
  return app.request(`${origin}${path}`, init, options.env ?? testEnv())
}

describe('開発用ログイン(3つの条件をすべて満たすときだけ)', () => {
  it('条件を満たせば、選択肢を返し、ログインでき、そのセッションで /api/me が使える', async () => {
    const list = await dev('/api/dev/users')
    expect(list.status).toBe(200)
    const { users } = (await list.json()) as { users: { discordId: string; label: string }[] }
    expect(users.length).toBeGreaterThan(0)
    expect(users.some((user) => user.discordId === MOCK_MEMBERS[5]!.user.id)).toBe(false) // Botは除く

    const login = await dev('/api/dev/login', { body: { discordId: MEMBER } })
    expect(login.status).toBe(200)
    const cookie = login.headers.get('Set-Cookie')!.split(';')[0]!
    expect(cookie).toMatch(/^__Host-session=/)

    const me = await app.request(
      'http://localhost/api/me',
      { headers: { Cookie: cookie } },
      testEnv(),
    )
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({ user: { displayName: '一般さん' } })
  })

  it('利用資格のチェックは、本番と同じ経路を通る(階級がなければ失敗し、ユーザーを作らない)', async () => {
    const res = await dev('/api/dev/login', { body: { discordId: NO_RANK } })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'auth' })
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    expect(count?.n).toBe(0)
  })

  it('DEV_LOGIN がなければ404', async () => {
    const res = await dev('/api/dev/users', { env: testEnv({ DEV_LOGIN: '' }) })
    expect(res.status).toBe(404)
  })

  it('ホストが localhost / 127.0.0.1 でなければ404', async () => {
    expect((await dev('/api/dev/users', { host: 'circle-app.example.workers.dev' })).status).toBe(
      404,
    )
    expect(
      (
        await dev('/api/dev/login', {
          host: 'circle-app.example.workers.dev',
          body: { discordId: MEMBER },
        })
      ).status,
    ).toBe(404)
    expect((await dev('/api/dev/users', { host: '127.0.0.1' })).status).toBe(200)
  })

  it('Cronの手動実行(同期)も、同じ条件で動く', async () => {
    const res = await dev('/api/dev/cron/sync', { body: {} })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ synced: true, purged: true })
    expect((await dev('/api/dev/cron/sync', { host: 'example.com', body: {} })).status).toBe(404)
  })

  it('Cronの手動実行(通知)も、同じ条件で動く', async () => {
    const res = await dev('/api/dev/cron/notify', { body: {} })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ sent: 0, failed: 0 })
    expect((await dev('/api/dev/cron/notify', { host: 'example.com', body: {} })).status).toBe(404)
  })
})
