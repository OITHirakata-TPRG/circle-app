import { beforeEach, describe, expect, it, vi } from 'vitest'

// ビルドに埋め込まれる値は、このテストでは固定する
vi.mock('../src/worker/generated/node-eol.json', () => ({
  default: { major: 26, eolDate: '2029-04-30', source: 'test', generatedAt: '' },
}))

import app from '../src/worker/app'
import { MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { loginWithDiscordId } from '../src/worker/services/auth'
import { createDeps } from '../src/worker/services/deps'
import {
  evaluateNodeEol,
  isStopped,
  levelOf,
  noticeThreshold,
  notifyNodeEol,
} from '../src/worker/services/node-eol'
import { ADMIN_CHANNEL_ID, makeDeps, resetDb, testConfig, testDiscord, testEnv } from './helpers'

beforeEach(resetDb)

const at = (date: string) => Math.floor(Date.parse(`${date}T12:00:00+09:00`) / 1000)
const DATA = { major: 26, eolDate: '2029-04-30' }

describe('段階と停止', () => {
  it('段階の境界: 181日=ok、180日=warn、31日=warn、30日=critical、0日(当日)=critical、-1日=expired', () => {
    expect(levelOf(181)).toBe('ok')
    expect(levelOf(180)).toBe('warn')
    expect(levelOf(31)).toBe('warn')
    expect(levelOf(30)).toBe('critical')
    expect(levelOf(0)).toBe('critical')
    expect(levelOf(-1)).toBe('expired')
    expect(levelOf(null)).toBe('ok')
  })

  it('残り日数は、JSTの日付で数える。期限の当日は動き、翌日から止まる', () => {
    expect(evaluateNodeEol(DATA, at('2029-04-29'), true)).toMatchObject({ daysLeft: 1 })
    const last = evaluateNodeEol(DATA, at('2029-04-30'), true)
    expect(last).toMatchObject({ daysLeft: 0, level: 'critical' })
    expect(isStopped(last)).toBe(false)
    const next = evaluateNodeEol(DATA, at('2029-05-01'), true)
    expect(next).toMatchObject({ daysLeft: -1, level: 'expired' })
    expect(isStopped(next)).toBe(true)
  })

  it('NODE_EOL_ENFORCE=off なら、期限切れでも止めない。日付が不明なら、警告も停止もしない', () => {
    expect(isStopped(evaluateNodeEol(DATA, at('2030-01-01'), false))).toBe(false)
    const unknown = evaluateNodeEol({ major: 99, eolDate: null }, at('2030-01-01'), true)
    expect(unknown).toMatchObject({ daysLeft: null, eolDate: null, level: 'ok' })
    expect(isStopped(unknown)).toBe(false)
    expect(evaluateNodeEol({ major: 1, eolDate: 'bad' }, at('2030-01-01'), true).eolDate).toBeNull()
  })

  it('通知のしきい値: 残り日数以上で、最も小さいもの', () => {
    expect(noticeThreshold(200)).toBeNull()
    expect(noticeThreshold(180)).toBe(180)
    expect(noticeThreshold(100)).toBe(180)
    expect(noticeThreshold(90)).toBe(90)
    expect(noticeThreshold(31)).toBe(90)
    expect(noticeThreshold(30)).toBe(30)
    expect(noticeThreshold(8)).toBe(30)
    expect(noticeThreshold(7)).toBe(7)
    expect(noticeThreshold(1)).toBe(7)
    expect(noticeThreshold(0)).toBe(0)
    expect(noticeThreshold(-1)).toBeNull()
    expect(noticeThreshold(null)).toBeNull()
  })
})

describe('管理用チャンネルへの通知', () => {
  it('しきい値ごとに1回だけ。次のしきい値に入ったら、また送る', async () => {
    const discord = testDiscord()
    const deps = (date: string) => makeDeps(discord.client, { now: at(date), config: testConfig() })

    expect(await notifyNodeEol(deps('2028-10-01'))).toBe('skipped') // 残り211日
    expect(discord.posts).toHaveLength(0)

    expect(await notifyNodeEol(deps('2028-11-10'))).toBe('sent') // 残り171日 → 180
    expect(await notifyNodeEol(deps('2028-11-11'))).toBe('skipped')
    expect(discord.posts).toHaveLength(1)
    expect(discord.posts[0]).toMatchObject({ channelId: ADMIN_CHANNEL_ID })
    expect(discord.posts[0]!.content).toContain('Node.js 26')
    expect(discord.posts[0]!.content).toContain('2029-04-30')

    expect(await notifyNodeEol(deps('2029-01-30'))).toBe('sent') // 残り90日 → 90
    expect(await notifyNodeEol(deps('2029-04-30'))).toBe('sent') // 当日 → 0
    expect(discord.posts.at(-1)!.content).toContain('明日から')
    expect(discord.posts).toHaveLength(3)
  })

  it('送れなかったら、記録せず、翌日にまた試す。チャンネルが未設定なら、何もしない', async () => {
    let fail = true
    const discord = testDiscord({
      postMessage: async () => {
        if (fail) throw new Error('x')
      },
    })
    const deps = makeDeps(discord.client, { now: at('2028-11-10') })
    expect(await notifyNodeEol(deps)).toBe('skipped')
    fail = false
    expect(await notifyNodeEol(deps)).toBe('sent')

    const none = makeDeps(testDiscord().client, {
      now: at('2028-11-10'),
      config: testConfig({ adminChannelId: undefined }),
    })
    expect(await notifyNodeEol(none)).toBe('skipped')
  })
})

describe('API', () => {
  async function cookieFor(discordId: string, vars: Record<string, string>) {
    const deps = await createDeps(testEnv(vars))
    const { token } = await loginWithDiscordId(deps, discordId, undefined)
    return `__Host-session=${token}`
  }

  it('期限が近いと、管理者にだけ adminAlert が入る(/api/me)。管理トップの nodeEol にも出る', async () => {
    const vars = { DEV_NOW: '2029-03-01T12:00:00+09:00' }
    const admin = await cookieFor(MOCK_MEMBERS[0]!.user.id, vars)
    const member = await cookieFor(MOCK_MEMBERS[2]!.user.id, vars)
    const get = async (cookie: string, path: string) =>
      (
        await app.request(`http://localhost${path}`, { headers: { Cookie: cookie } }, testEnv(vars))
      ).json()

    expect(await get(admin, '/api/me')).toMatchObject({
      adminAlert: {
        nodeEol: { level: 'warn', major: 26, eolDate: '2029-04-30', daysLeft: 60, enforced: true },
      },
    })
    expect(await get(member, '/api/me')).toMatchObject({ adminAlert: null })
    expect(await get(admin, '/api/circle/status')).toMatchObject({
      nodeEol: { level: 'warn', daysLeft: 60 },
    })
  })

  it('期限の翌日から、/api/* は503。NODE_EOL_ENFORCE=off なら、動く', async () => {
    const vars = { DEV_NOW: '2029-05-01T12:00:00+09:00' }
    const call = (path: string, extra: Record<string, string> = {}) =>
      app.request(`http://localhost${path}`, {}, testEnv({ ...vars, ...extra }))

    const stopped = await call('/api/me')
    expect(stopped.status).toBe(503)
    expect(await stopped.json()).toMatchObject({ error: { code: 'service_unavailable' } })
    expect((await call('/api/auth/me-nothing')).status).toBe(503)
    expect(
      (await app.request('http://localhost/interactions/main', { method: 'POST' }, testEnv(vars)))
        .status,
    ).toBe(503)

    const allowed = await call('/api/me', { NODE_EOL_ENFORCE: 'off' })
    expect(allowed.status).toBe(401) // 止まらず、ふつうに認証へ進む
  })
})
