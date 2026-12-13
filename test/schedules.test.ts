import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import app from '../src/worker/app'
import { MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { startAtFrom } from '../src/shared/time'
import { loginWithDiscordId } from '../src/worker/services/auth'
import { createDeps } from '../src/worker/services/deps'
import { resetDb, testEnv } from './helpers'

// 今日は、2026-12-12(JST)。入力できるのは、2026-12-12 〜 2027-01-31
const TODAY = '2026-12-12'
const LAST = '2027-01-31'
const environment = testEnv({ DEV_NOW: '2026-12-12T10:00:00+09:00' })

const MEMBER = MOCK_MEMBERS[2]!.user.id
const GM = MOCK_MEMBERS[1]!.user.id
const JUNIOR = MOCK_MEMBERS[3]!.user.id

beforeEach(resetDb)

async function login(discordId: string) {
  const deps = await createDeps(environment)
  const { token, userId } = await loginWithDiscordId(deps, discordId, undefined)
  return { cookie: `__Host-session=${token}`, userId }
}

type Me = Awaited<ReturnType<typeof login>>

function api(me: Me, path: string, body?: unknown) {
  const headers = new Headers({ Cookie: me.cookie })
  const init: RequestInit = { headers }
  if (body !== undefined) {
    init.method = 'PATCH'
    headers.set('Origin', 'http://localhost')
    headers.set('Content-Type', 'application/json')
    init.body = JSON.stringify(body)
  }
  return app.request(`http://localhost${path}`, init, environment)
}

const patch = (me: Me, date: string, body: unknown) => api(me, `/api/me/schedule/${date}`, body)
const get = (me: Me, from = TODAY, to = '2026-12-31') =>
  api(me, `/api/me/schedule?from=${from}&to=${to}`)
// テストの中で、レスポンスの形を、その場で確かめるため、緩い型にする
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (res: Response) => (await res.json()) as Record<string, any>

/** 卓・メンバー・回を作る(回の登録は、段階③のAPIでするので、ここでは、SQLで直接) */
async function createGame(options: {
  id: string
  name: string
  members: string[]
  status?: 'active' | 'ended'
  sessions?: {
    id: string
    date: string
    time: string
    audience?: 'all' | 'selected'
    participants?: string[]
  }[]
}) {
  const db = env.DB
  const ended = options.status === 'ended'
  await db
    .prepare(
      `INSERT INTO games (id, name, gm_user_id, status, ended_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 0)`,
    )
    .bind(
      options.id,
      options.name,
      options.members[0],
      options.status ?? 'active',
      ended ? 1 : null,
    )
    .run()
  for (const userId of options.members) {
    await db
      .prepare(`INSERT INTO game_members (game_id, user_id) VALUES (?1, ?2)`)
      .bind(options.id, userId)
      .run()
  }
  for (const session of options.sessions ?? []) {
    const startAt = startAtFrom(session.date, session.time)!
    await db
      .prepare(
        `INSERT INTO game_sessions (id, game_id, date, day_or_night, start_at, audience, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)`,
      )
      .bind(
        session.id,
        options.id,
        session.date,
        session.time >= '19:00' ? 'night' : 'day',
        startAt,
        session.audience ?? 'all',
      )
      .run()
    for (const userId of session.participants ?? []) {
      await db
        .prepare(`INSERT INTO session_members (session_id, game_id, user_id) VALUES (?1, ?2, ?3)`)
        .bind(session.id, options.id, userId)
        .run()
    }
  }
}

const rows = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM user_schedules').first<{ n: number }>())!.n

describe('PATCH /api/me/schedule/:date', () => {
  it('項目を送ると保存し、送らなかった項目は、そのまま(マージ)', async () => {
    const me = await login(MEMBER)
    let res = await patch(me, '2026-12-20', { dayStatus: 'ok', nightStatus: 'ng' })
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({
      entry: {
        date: '2026-12-20',
        dayStatus: 'ok',
        dayNote: null,
        nightStatus: 'ng',
        nightNote: null,
      },
      ignored: [],
    })

    res = await patch(me, '2026-12-20', { nightNote: '21時以降なら' })
    expect((await json(res)).entry).toMatchObject({
      dayStatus: 'ok',
      nightStatus: 'ng',
      nightNote: '21時以降なら',
    })
  })

  it('null は未入力に戻す。4項目がすべて空になったら、行を削除する(entry は null)', async () => {
    const me = await login(MEMBER)
    await patch(me, '2026-12-20', { dayStatus: 'ok', nightNote: 'メモ' })
    expect(await rows()).toBe(1)

    let res = await patch(me, '2026-12-20', { dayStatus: null })
    expect((await json(res)).entry).toMatchObject({ dayStatus: null, nightNote: 'メモ' })
    expect(await rows()).toBe(1)

    res = await patch(me, '2026-12-20', { nightNote: null })
    expect(await json(res)).toEqual({ entry: null, ignored: [] })
    expect(await rows()).toBe(0)
  })

  it('何もない日をクリアしても、エラーにならない(行を作らない)', async () => {
    const me = await login(MEMBER)
    const res = await patch(me, '2026-12-20', { dayStatus: null })
    expect(res.status).toBe(200)
    expect((await json(res)).entry).toBeNull()
    expect(await rows()).toBe(0)
  })

  it('メモ: 前後の空白を除き、空文字は null。50文字まで(絵文字も1文字)', async () => {
    const me = await login(MEMBER)
    let res = await patch(me, '2026-12-20', { dayNote: '  仕事次第  ' })
    expect((await json(res)).entry.dayNote).toBe('仕事次第')

    res = await patch(me, '2026-12-20', { dayNote: '   ', nightStatus: 'ok' })
    expect((await json(res)).entry).toMatchObject({ dayNote: null, nightStatus: 'ok' })

    res = await patch(me, '2026-12-20', { dayNote: 'あ'.repeat(50) })
    expect(res.status).toBe(200)
    res = await patch(me, '2026-12-20', { nightNote: '😀'.repeat(50) })
    expect(res.status).toBe(200)
    res = await patch(me, '2026-12-20', { dayNote: 'あ'.repeat(51) })
    expect(res.status).toBe(400)
    expect((await json(res)).error.code).toBe('validation_error')
  })

  it('入力できる日付は、今日〜翌月末。範囲外は out_of_range', async () => {
    const me = await login(MEMBER)
    expect((await patch(me, TODAY, { dayStatus: 'ok' })).status).toBe(200)
    expect((await patch(me, LAST, { dayStatus: 'ok' })).status).toBe(200)

    for (const date of ['2026-12-11', '2027-02-01']) {
      const res = await patch(me, date, { dayStatus: 'ok' })
      expect(res.status).toBe(400)
      expect((await json(res)).error.code).toBe('out_of_range')
    }
  })

  it('入力の検証: 実在しない日付、状態、空の本文、未知のキー', async () => {
    const me = await login(MEMBER)
    expect((await patch(me, '2026-02-30', { dayStatus: 'ok' })).status).toBe(400)
    expect((await patch(me, 'tomorrow', { dayStatus: 'ok' })).status).toBe(400)
    expect((await patch(me, '2026-12-20', { dayStatus: 'maybe' })).status).toBe(400)
    expect((await patch(me, '2026-12-20', {})).status).toBe(400)
    expect((await patch(me, '2026-12-20', { dayStatus: 'ok', extra: 1 })).status).toBe(400)
  })

  it('他人の予定は、書き換えられない(対象は、セッションから取る。userId を送っても拒否)', async () => {
    const me = await login(MEMBER)
    const other = await login(JUNIOR)
    const res = await patch(me, '2026-12-20', { dayStatus: 'ok', userId: other.userId })
    expect(res.status).toBe(400)
    await patch(me, '2026-12-20', { dayStatus: 'ok' })
    const mine = await json(await get(me))
    const theirs = await json(await get(other))
    expect(mine.entries).toHaveLength(1)
    expect(theirs.entries).toEqual([])
  })

  it('未ログインは401', async () => {
    const res = await app.request(
      'http://localhost/api/me/schedule/2026-12-20',
      {
        method: 'PATCH',
        headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({ dayStatus: 'ok' }),
      },
      environment,
    )
    expect(res.status).toBe(401)
  })
})

describe('GET /api/me/schedule', () => {
  it('期間内の自分の予定だけを、日付順に返す(未入力の日は含まない)', async () => {
    const me = await login(MEMBER)
    await patch(me, '2026-12-25', { dayStatus: 'ok' })
    await patch(me, '2026-12-14', { nightStatus: 'ng' })
    await patch(me, '2027-01-10', { dayStatus: 'ok' })
    const body = await json(await get(me, TODAY, '2026-12-31'))
    expect(body.entries.map((e: { date: string }) => e.date)).toEqual(['2026-12-14', '2026-12-25'])
    expect(body.locks).toEqual([])
  })

  it('期間の検証: from > to、93日を超える期間、不正な日付、省略は 400', async () => {
    const me = await login(MEMBER)
    expect((await get(me, '2026-12-20', '2026-12-19')).status).toBe(400)
    expect((await get(me, '2026-12-01', '2027-03-04')).status).toBe(400) // 94日
    expect((await get(me, '2026-12-01', '2027-03-03')).status).toBe(200) // 93日
    expect((await get(me, 'x', '2026-12-31')).status).toBe(400)
    expect((await api(me, '/api/me/schedule')).status).toBe(400)
  })
})

describe('予定のロック(自分が参加する、確定済みの回がある枠)', () => {
  it('ロックを返す。別の卓の回も含み、終了した卓・参加していない卓・他の人だけの回は含まない', async () => {
    const me = await login(MEMBER)
    const gm = await login(GM)
    const junior = await login(JUNIOR)
    await createGame({
      id: 'g1',
      name: '卓A',
      members: [gm.userId, me.userId],
      sessions: [
        { id: 's1', date: '2026-12-20', time: '21:00' },
        {
          id: 's2',
          date: '2026-12-21',
          time: '13:00',
          audience: 'selected',
          participants: [gm.userId],
        }, // 自分は不参加
        {
          id: 's3',
          date: '2026-12-22',
          time: '13:00',
          audience: 'selected',
          participants: [me.userId],
        },
      ],
    })
    await createGame({
      id: 'g2',
      name: '卓B',
      members: [junior.userId, me.userId],
      sessions: [{ id: 's4', date: '2026-12-20', time: '21:30' }], // 同じ枠に、別の卓
    })
    await createGame({
      id: 'g3',
      name: '終了した卓',
      members: [gm.userId, me.userId],
      status: 'ended',
      sessions: [{ id: 's5', date: '2026-12-23', time: '13:00' }],
    })
    await createGame({
      id: 'g4',
      name: '自分がいない卓',
      members: [gm.userId, junior.userId],
      sessions: [{ id: 's6', date: '2026-12-24', time: '13:00' }],
    })

    const { locks } = await json(await get(me))
    expect(locks).toEqual([
      { date: '2026-12-20', period: 'night', gameId: 'g1', gameName: '卓A', sessionId: 's1' },
      { date: '2026-12-20', period: 'night', gameId: 'g2', gameName: '卓B', sessionId: 's4' },
      { date: '2026-12-22', period: 'day', gameId: 'g1', gameName: '卓A', sessionId: 's3' },
    ])
  })

  it('ロックされた枠を ok にする更新は無視する。保存済みの値は書き換えず、回が取り消されれば、元に戻る', async () => {
    const me = await login(MEMBER)
    const gm = await login(GM)
    await createGame({
      id: 'g1',
      name: '卓A',
      members: [gm.userId, me.userId],
      sessions: [{ id: 's1', date: '2026-12-20', time: '21:00' }],
    })
    await patch(me, '2026-12-20', { nightStatus: 'ng', dayStatus: 'ok' })

    // 夜はロック: ok にしても、無視される(昼は通る)
    const res = await patch(me, '2026-12-20', {
      nightStatus: 'ok',
      dayStatus: 'ng',
      nightNote: '参加します',
    })
    expect(await json(res)).toEqual({
      entry: {
        date: '2026-12-20',
        dayStatus: 'ng',
        dayNote: null,
        nightStatus: 'ng',
        nightNote: '参加します',
      },
      ignored: ['night'],
    })

    // 回が取り消されたら、ロックが外れ、保存済みの入力がそのまま見える
    await env.DB.prepare(`DELETE FROM game_sessions WHERE id = 's1'`).run()
    const body = await json(await get(me))
    expect(body.locks).toEqual([])
    expect(body.entries[0]).toMatchObject({ nightStatus: 'ng' })
  })

  it('ロックされた枠でも、ng・未入力・メモは更新できる', async () => {
    const me = await login(MEMBER)
    const gm = await login(GM)
    await createGame({
      id: 'g1',
      name: '卓A',
      members: [gm.userId, me.userId],
      sessions: [{ id: 's1', date: '2026-12-20', time: '21:00' }],
    })
    const res = await patch(me, '2026-12-20', { nightStatus: 'ng', nightNote: 'メモ' })
    expect(await json(res)).toMatchObject({
      entry: { nightStatus: 'ng', nightNote: 'メモ' },
      ignored: [],
    })
  })
})

describe('GET /api/home', () => {
  it('参加している進行中の卓を、直近の開催順に。予定のない卓は最後(next: null)', async () => {
    const me = await login(MEMBER)
    const gm = await login(GM)
    await createGame({
      id: 'g1',
      name: 'あ卓(予定なし)',
      members: [gm.userId, me.userId],
    })
    await createGame({
      id: 'g2',
      name: 'い卓',
      members: [gm.userId, me.userId],
      sessions: [
        { id: 's-past', date: '2026-12-11', time: '21:00' }, // 昨日は、対象外
        { id: 's-late', date: '2026-12-25', time: '21:00' },
        { id: 's-soon', date: '2026-12-14', time: '13:00' },
      ],
    })
    await createGame({
      id: 'g3',
      name: 'う卓',
      members: [gm.userId, me.userId],
      sessions: [{ id: 's-today', date: TODAY, time: '21:00' }],
    })
    await createGame({
      id: 'g4',
      name: '終了した卓',
      members: [gm.userId, me.userId],
      status: 'ended',
      sessions: [{ id: 's-ended', date: '2026-12-13', time: '13:00' }],
    })
    await createGame({
      id: 'g5',
      name: '不参加の卓',
      members: [gm.userId],
      sessions: [{ id: 's-x', date: '2026-12-13', time: '13:00' }],
    })

    const res = await api(me, '/api/home')
    expect(res.status).toBe(200)
    const { games } = (await json(res)) as {
      games: { id: string; next: { sessionId: string; period: string } | null }[]
    }
    expect(games.map((g) => g.id)).toEqual(['g3', 'g2', 'g1'])
    expect(games[0]!.next).toMatchObject({ sessionId: 's-today', period: 'night' })
    expect(games[1]!.next).toMatchObject({ sessionId: 's-soon', period: 'day' })
    expect(games[2]!.next).toBeNull()
  })

  it('限定の回は、自分が参加するものだけが「次の予定」になる', async () => {
    const me = await login(MEMBER)
    const gm = await login(GM)
    await createGame({
      id: 'g1',
      name: '卓A',
      members: [gm.userId, me.userId],
      sessions: [
        {
          id: 's-gm-only',
          date: '2026-12-13',
          time: '13:00',
          audience: 'selected',
          participants: [gm.userId],
        },
        { id: 's-all', date: '2026-12-20', time: '21:00' },
      ],
    })
    const { games } = await json(await api(me, '/api/home'))
    expect(games[0].next.sessionId).toBe('s-all')
    const gmHome = await json(await api(gm, '/api/home'))
    expect(gmHome.games[0].next.sessionId).toBe('s-gm-only')
  })
})
