import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, todayJst } from '../src/shared/time'
import app from '../src/worker/app'
import { MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { insertAuditLog } from '../src/worker/db/audit'
import { findUserByDiscordId } from '../src/worker/db/users'
import { loginWithDiscordId } from '../src/worker/services/auth'
import { createDeps } from '../src/worker/services/deps'
import { NOW, resetDb, testEnv } from './helpers'

const ORIGIN = 'http://localhost'
const [ADMIN, GM, MEMBER] = MOCK_MEMBERS.map((member) => member.user.id) as [string, string, string]
const testEnvironment = testEnv()

beforeEach(resetDb)

async function cookieFor(discordId: string): Promise<string> {
  const deps = await createDeps(testEnvironment)
  const { token } = await loginWithDiscordId(deps, discordId, undefined)
  return `__Host-session=${token}`
}

async function call(cookie: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Cookie', cookie)
  if (init.method && init.method !== 'GET') headers.set('Origin', ORIGIN)
  if (init.body) headers.set('Content-Type', 'application/json')
  return app.request(`${ORIGIN}${path}`, { ...init, headers }, testEnvironment)
}

const json = (value: unknown) => ({ body: JSON.stringify(value) })

async function audit(action: string, at: number, extra: { actorId?: string; id?: string } = {}) {
  await insertAuditLog(env.DB, {
    id: extra.id ?? `${action}-${at}`,
    actorId: extra.actorId ?? 'system',
    actorName: 'システム',
    action,
    targetType: 'system',
    targetId: 'x',
    detail: null,
    byAdmin: false,
    source: 'cron',
    createdAt: at,
  })
}

describe('管理者だけ', () => {
  it('一般のメンバーには、すべて404', async () => {
    const cookie = await cookieFor(MEMBER)
    for (const path of ['/api/circle/status', '/api/circle/logs', '/api/circle/members']) {
      expect((await call(cookie, path)).status).toBe(404)
    }
  })
})

describe('GET /api/circle/status', () => {
  it('同期の記録がなければ、警告(syncStale)。猶予中・GM不在の卓・通知の失敗を返す', async () => {
    const cookie = await cookieFor(ADMIN)
    // 猶予中のユーザー
    const member = await cookieFor(MEMBER)
    expect(member).toBeTruthy()
    const user = await findUserByDiscordId(env.DB, MEMBER)
    await env.DB.prepare('UPDATE users SET left_at = ?1 WHERE id = ?2')
      .bind(NOW - 86_400, user!.id)
      .run()
    // GM不在の卓
    await env.DB.prepare(
      `INSERT INTO games (id, name, gm_user_id, status, created_at) VALUES ('g1', 'GM不在卓', NULL, 'active', 0)`,
    ).run()

    const body = (await (await call(cookie, '/api/circle/status')).json()) as {
      lastSync: unknown
      syncStale: boolean
      gracePeriod: { displayName: string; leftAt: number; deleteAt: number }[]
      gmlessGames: { id: string; name: string }[]
      notifyFailures: unknown[]
      nodeEol: { level: string }
    }
    expect(body.lastSync).toBeNull()
    expect(body.syncStale).toBe(true)
    expect(body.gracePeriod).toEqual([
      { displayName: '一般さん', leftAt: NOW - 86_400, deleteAt: NOW - 86_400 + 3 * 86_400 },
    ])
    expect(body.gmlessGames).toEqual([{ id: 'g1', name: 'GM不在卓' }])
    expect(body.notifyFailures).toEqual([])
    expect(body.nodeEol.level).toBe('ok')
  })

  it('同期のあとは、結果が出て、警告は消える。失敗した同期だけなら、警告のまま', async () => {
    const cookie = await cookieFor(ADMIN)
    const sync = await call(cookie, '/api/circle/sync', { method: 'POST', ...json({}) })
    expect(sync.status).toBe(200)
    const body = (await (await call(cookie, '/api/circle/status')).json()) as {
      lastSync: { source: string; ok: boolean; counts: unknown }
      syncStale: boolean
    }
    expect(body.lastSync).toMatchObject({ source: 'web', ok: true })
    expect(body.lastSync.counts).not.toBeNull()
    expect(body.syncStale).toBe(false)

    await env.DB.prepare(`DELETE FROM audit_logs WHERE action = 'members.sync'`).run()
    await env.DB.prepare(
      `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, detail, by_admin, source, created_at)
       VALUES ('f', 'system', 'システム', 'members.sync', 'system', 'sync', '{"ok":false,"error":"discord_403"}', 0, 'cron', ?1)`,
    )
      .bind(NOW)
      .run()
    const failed = (await (await call(cookie, '/api/circle/status')).json()) as {
      lastSync: { ok: boolean; error: string }
      syncStale: boolean
    }
    expect(failed.lastSync).toMatchObject({ ok: false, error: 'discord_403' })
    expect(failed.syncStale).toBe(true)
  })

  it('通知の失敗: 試行が3回に達した回と、開始を過ぎても送れていない回', async () => {
    const cookie = await cookieFor(ADMIN)
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO games (id, name, gm_user_id, status, notify_channel_id, created_at) VALUES ('g', '卓A', NULL, 'active', '1', 0)`,
      ),
      // 3回失敗(未来の回)
      env.DB.prepare(
        `INSERT INTO game_sessions (id, game_id, date, day_or_night, start_at, notify_at, notify_attempts, notify_error, created_at)
         VALUES ('s1', 'g', strftime('%Y-%m-%d', ?1 + 86400, 'unixepoch', '+9 hours'), 'night', ?1 + 86400, ?1 - 3600, 3, 'discord_403', 0)`,
      ).bind(NOW + 3 * 3600 - ((NOW + 3 * 3600) % 86_400) + 12 * 3600),
    ])
    const body = (await (await call(cookie, '/api/circle/status')).json()) as {
      notifyFailures: { sessionId: string; attempts: number; error: string }[]
    }
    expect(body.notifyFailures.map((row) => row.sessionId)).toEqual(['s1'])
    expect(body.notifyFailures[0]).toMatchObject({ attempts: 3, error: 'discord_403' })
  })
})

describe('GET /api/circle/logs', () => {
  it('新しい順。カーソルで続きを読める。操作者・種類・期間で絞れる', async () => {
    const cookie = await cookieFor(ADMIN)
    await audit('a.first', NOW - 300, { id: 'l1' })
    await audit('b.second', NOW - 200, { id: 'l2', actorId: 'u2' })
    await audit('a.third', NOW - 100, { id: 'l3' })
    await audit('a.same', NOW - 100, { id: 'l4' }) // 同時刻は、IDの降順

    const page1 = (await (await call(cookie, '/api/circle/logs?limit=2')).json()) as {
      items: { id: string }[]
      nextCursor: string | null
    }
    expect(page1.items.map((item) => item.id)).toEqual(['l4', 'l3'])
    expect(page1.nextCursor).not.toBeNull()
    const page2 = (await (
      await call(cookie, `/api/circle/logs?limit=2&before=${encodeURIComponent(page1.nextCursor!)}`)
    ).json()) as { items: { id: string }[]; nextCursor: string | null }
    expect(page2.items.map((item) => item.id)).toEqual(['l2', 'l1'])
    expect(page2.nextCursor).toBeNull()

    const byActor = (await (await call(cookie, '/api/circle/logs?actor=u2')).json()) as {
      items: { id: string }[]
    }
    expect(byActor.items.map((item) => item.id)).toEqual(['l2'])
    const byAction = (await (await call(cookie, '/api/circle/logs?action=a.first')).json()) as {
      items: { id: string }[]
    }
    expect(byAction.items.map((item) => item.id)).toEqual(['l1'])

    const today = todayJst(NOW)
    const inRange = (await (
      await call(cookie, `/api/circle/logs?from=${today}&to=${today}`)
    ).json()) as { items: unknown[] }
    expect(inRange.items.length).toBeGreaterThan(0)
    const before = (await (
      await call(cookie, `/api/circle/logs?to=${addDays(today, -10)}`)
    ).json()) as { items: unknown[] }
    expect(before.items).toEqual([])
  })

  it('不正なカーソル・日付・件数は、400', async () => {
    const cookie = await cookieFor(ADMIN)
    for (const query of ['before=%%%', 'before=abc', 'from=2026-13-45', 'limit=1000', 'limit=0']) {
      expect((await call(cookie, `/api/circle/logs?${query}`)).status).toBe(400)
    }
  })
})

describe('メンバー', () => {
  it('一覧: 名前・階級・期で絞れる(%や_は、ただの文字として扱う)', async () => {
    const cookie = await cookieFor(ADMIN)
    for (const id of [GM, MEMBER]) await cookieFor(id)
    const names = async (query: string) =>
      (
        (await (await call(cookie, `/api/circle/members${query}`)).json()) as {
          items: { user: { displayName: string } }[]
        }
      ).items.map((item) => item.user.displayName)

    expect((await names('')).sort()).toEqual(['GM太郎', '一般さん', '管理者さん'].sort())
    expect(await names('?q=一般')).toEqual(['一般さん'])
    expect(await names('?q=%25')).toEqual([])
    expect(await names('?rank=2')).toEqual(['一般さん'])
    expect(await names('?term=24')).toEqual(['GM太郎', '一般さん'].sort())
  })

  it('詳細: 参加している卓つき。存在しないユーザーは404', async () => {
    const cookie = await cookieFor(ADMIN)
    await cookieFor(GM)
    const gm = await findUserByDiscordId(env.DB, GM)
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO games (id, name, gm_user_id, status, created_at) VALUES ('g', '卓A', ?1, 'active', 0)`,
      ).bind(gm!.id),
      env.DB.prepare(`INSERT INTO game_members (game_id, user_id) VALUES ('g', ?1)`).bind(gm!.id),
    ])
    const detail = (await (await call(cookie, `/api/circle/members/${gm!.id}`)).json()) as {
      user: { displayName: string }
      discordId: string
      games: { id: string; isGm: boolean }[]
    }
    expect(detail.user.displayName).toBe('GM太郎')
    expect(detail.discordId).toBe(GM)
    expect(detail.games).toEqual([{ id: 'g', name: '卓A', status: 'active', isGm: true }])
    expect((await call(cookie, '/api/circle/members/nobody')).status).toBe(404)
  })

  it('他人の予定を、見て、変更できる。操作ログに、変更前後が残る', async () => {
    const cookie = await cookieFor(ADMIN)
    await cookieFor(MEMBER)
    const member = await findUserByDiscordId(env.DB, MEMBER)
    const date = addDays(todayJst(Math.floor(Date.now() / 1000)), 2)

    const patch = await call(cookie, `/api/circle/members/${member!.id}/schedule/${date}`, {
      method: 'PATCH',
      ...json({ dayStatus: 'ok', nightNote: '遅れる' }),
    })
    expect(patch.status).toBe(200)
    const view = (await (
      await call(cookie, `/api/circle/members/${member!.id}/schedule?from=${date}&to=${date}`)
    ).json()) as { entries: { date: string; dayStatus: string; nightNote: string }[] }
    expect(view.entries).toEqual([
      expect.objectContaining({ date, dayStatus: 'ok', nightNote: '遅れる' }),
    ])

    const logs = (await (
      await call(cookie, '/api/circle/logs?action=schedule.admin_update')
    ).json()) as {
      items: { targetId: string; byAdmin: boolean; source: string; detail: string }[]
    }
    expect(logs.items).toHaveLength(1)
    expect(logs.items[0]).toMatchObject({ targetId: member!.id, byAdmin: true, source: 'web' })
    const detail = JSON.parse(logs.items[0]!.detail) as {
      before: unknown
      after: { dayStatus: string }
    }
    expect(detail.before).toBeNull()
    expect(detail.after.dayStatus).toBe('ok')

    // 過去の日付・存在しないユーザー
    const past = await call(
      cookie,
      `/api/circle/members/${member!.id}/schedule/${addDays(todayJst(Math.floor(Date.now() / 1000)), -1)}`,
      {
        method: 'PATCH',
        ...json({ dayStatus: 'ok' }),
      },
    )
    expect(past.status).toBe(400)
    const none = await call(cookie, `/api/circle/members/nobody/schedule/${date}`, {
      method: 'PATCH',
      ...json({ dayStatus: 'ok' }),
    })
    expect(none.status).toBe(404)
  })

  it('強制ログアウト: そのユーザーの全セッションが消え、操作ログに残る(204)', async () => {
    const cookie = await cookieFor(ADMIN)
    const memberCookie = await cookieFor(MEMBER)
    const second = await cookieFor(MEMBER)
    const member = await findUserByDiscordId(env.DB, MEMBER)
    expect((await call(memberCookie, '/api/me')).status).toBe(200)

    const res = await call(cookie, `/api/circle/members/${member!.id}/logout`, { method: 'POST' })
    expect(res.status).toBe(204)
    expect((await call(memberCookie, '/api/me')).status).toBe(401)
    expect((await call(second, '/api/me')).status).toBe(401)
    const logs = (await (
      await call(cookie, '/api/circle/logs?action=user.force_logout')
    ).json()) as {
      items: unknown[]
    }
    expect(logs.items).toHaveLength(1)
    expect(
      (await call(cookie, '/api/circle/members/nobody/logout', { method: 'POST' })).status,
    ).toBe(404)
    // 管理者自身のセッションは、そのまま
    expect((await call(cookie, '/api/me')).status).toBe(200)
  })
})

describe('失敗した通知の削除と、階級の名前', () => {
  it('削除すると、一覧から消え(当日通知なし)、操作ログに残る。二重の削除は409、存在しない回は404', async () => {
    const cookie = await cookieFor(ADMIN)
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO games (id, name, gm_user_id, status, notify_channel_id, created_at) VALUES ('g', '卓A', NULL, 'active', '1', 0)`,
      ),
      env.DB.prepare(
        `INSERT INTO game_sessions (id, game_id, date, day_or_night, start_at, notify_at, notify_attempts, notify_error, created_at)
         VALUES ('s1', 'g', '3000-01-01', 'night', 32503723200, 3600, 3, 'discord_403', 0)`,
      ),
    ])
    const failures = async () =>
      (
        (await (await call(cookie, '/api/circle/status')).json()) as {
          notifyFailures: { sessionId: string }[]
        }
      ).notifyFailures.map((row) => row.sessionId)
    expect(await failures()).toEqual(['s1'])

    expect(
      (await call(cookie, '/api/circle/sessions/s1/notify', { method: 'DELETE' })).status,
    ).toBe(204)
    expect(await failures()).toEqual([])
    expect(
      (await call(cookie, '/api/circle/sessions/s1/notify', { method: 'DELETE' })).status,
    ).toBe(409)
    expect(
      (await call(cookie, '/api/circle/sessions/none/notify', { method: 'DELETE' })).status,
    ).toBe(404)
    const logs = (await (
      await call(cookie, '/api/circle/logs?action=session.notify.dismiss')
    ).json()) as {
      items: unknown[]
    }
    expect(logs.items).toHaveLength(1)
  })

  it('階級は、番号とロールの名前で返す', async () => {
    const cookie = await cookieFor(ADMIN)
    const body = (await (await call(cookie, '/api/circle/ranks')).json()) as {
      items: { level: number; name: string }[]
    }
    expect(body.items).toEqual([
      { level: 1, name: '階級1' },
      { level: 2, name: '階級2' },
      { level: 3, name: '階級3' },
      { level: 4, name: '階級4' },
    ])
  })
})
