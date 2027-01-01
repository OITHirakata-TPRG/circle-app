import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { startAtFrom } from '../src/shared/time'
import app from '../src/worker/app'
import { MOCK_MEMBERS, MOCK_THREADS } from '../src/worker/dev/fixtures'
import { loginWithDiscordId } from '../src/worker/services/auth'
import { createDeps } from '../src/worker/services/deps'
import { resetDb, testEnv } from './helpers'

// 今日は、2026-12-12(JST)10:00
const environment = testEnv({ DEV_NOW: '2026-12-12T10:00:00+09:00' })
const at = (date: string, time: string) => startAtFrom(date, time)!

const ADMIN = MOCK_MEMBERS[0]!.user.id
const GM = MOCK_MEMBERS[1]!.user.id
const MEMBER = MOCK_MEMBERS[2]!.user.id
const JUNIOR = MOCK_MEMBERS[3]!.user.id

beforeEach(resetDb)

async function login(discordId: string) {
  const deps = await createDeps(environment)
  const { token, userId } = await loginWithDiscordId(deps, discordId, undefined)
  return { cookie: `__Host-session=${token}`, userId }
}
type Me = Awaited<ReturnType<typeof login>>

async function call(me: Me, method: string, path: string, body?: unknown) {
  const headers = new Headers({ Cookie: me.cookie })
  const init: RequestInit = { method, headers }
  if (method !== 'GET') headers.set('Origin', 'http://localhost')
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json')
    init.body = JSON.stringify(body)
  }
  return app.request(`http://localhost${path}`, init, environment)
}
// テストの中で、レスポンスの形を、その場で確かめるため、緩い型にする
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (res: Response) => (await res.json()) as Record<string, any>

type Actors = { admin: Me; gm: Me; member: Me; junior: Me }
async function actors(): Promise<Actors> {
  return {
    admin: await login(ADMIN),
    gm: await login(GM),
    member: await login(MEMBER),
    junior: await login(JUNIOR),
  }
}

/** GMが作った卓(メンバー: GM、一般さん) */
async function newGame(who: Actors, name = '卓A', memberIds: string[] = [who.member.userId]) {
  const res = await call(who.gm, 'POST', '/api/games', { name, memberIds })
  expect(res.status).toBe(201)
  return (await json(res)).id as string
}

const session = (overrides: Record<string, unknown> = {}) => ({
  date: '2026-12-20',
  startTime: '21:00',
  ...overrides,
})

const auditActions = async () =>
  (
    await env.DB.prepare('SELECT action, by_admin FROM audit_logs ORDER BY created_at, rowid').all<{
      action: string
      by_admin: number
    }>()
  ).results

describe('卓の作成・一覧・詳細', () => {
  it('作成した人が、GMとメンバーになる。名前の空白は除く。操作ログに残る', async () => {
    const who = await actors()
    const res = await call(who.gm, 'POST', '/api/games', {
      name: '  深淵の卓  ',
      memberIds: [who.member.userId],
    })
    expect(res.status).toBe(201)
    const detail = await json(await call(who.member, 'GET', `/api/games/${(await json(res)).id}`))
    expect(detail.name).toBe('深淵の卓')
    expect(detail.gm.id).toBe(who.gm.userId)
    expect(detail.members.map((m: { id: string }) => m.id).sort()).toEqual(
      [who.gm.userId, who.member.userId].sort(),
    )
    expect(detail.notify).toBeNull()
    expect(await auditActions()).toEqual([{ action: 'game.create', by_admin: 0 }])
  })

  it('入力の検証: 名前は1〜50文字、メンバーは在籍中のユーザー、未知のキーは拒否', async () => {
    const who = await actors()
    for (const body of [
      { name: '   ' },
      { name: 'あ'.repeat(51) },
      { name: 'x', memberIds: ['no-such-user'] },
      { name: 'x', notifyChannelId: 'abc' },
      { name: 'x', gmUserId: who.member.userId },
    ]) {
      expect((await call(who.gm, 'POST', '/api/games', body)).status).toBe(400)
    }
    expect((await call(who.gm, 'POST', '/api/games', { name: 'あ'.repeat(50) })).status).toBe(201)
  })

  it('一覧: 自分の卓 / すべて、進行中 / 終了。GM不在も含む。次の回は、見られるものだけ', async () => {
    const who = await actors()
    const mine = await newGame(who, '一般さんの卓')
    const others = await newGame(who, 'GMだけの卓', [])
    await call(who.gm, 'POST', `/api/games/${mine}/sessions`, session())
    await call(who.gm, 'POST', `/api/games/${others}/sessions`, session({ date: '2026-12-15' }))
    await call(who.gm, 'PATCH', `/api/games/${others}`, { status: 'ended' })

    const list = async (me: Me, query: string) =>
      (await json(await call(me, 'GET', `/api/games${query}`))).games as {
        id: string
        gm: { id: string } | null
        memberCount: number
        notifyChannelSet: boolean
        next: { period: string } | null
      }[]

    const active = await list(who.member, '')
    expect(active.map((g) => g.id)).toEqual([mine])
    expect(active[0]).toMatchObject({
      memberCount: 2,
      notifyChannelSet: false,
      next: { period: 'night' },
    })
    expect(active[0]!.gm!.id).toBe(who.gm.userId)
    expect((await list(who.member, '?status=ended')).map((g) => g.id)).toEqual([])
    expect((await list(who.member, '?scope=all&status=ended')).map((g) => g.id)).toEqual([others])
    expect((await list(who.junior, '')).length).toBe(0)
    expect((await list(who.junior, '?scope=all')).map((g) => g.id)).toEqual([mine])
    expect((await call(who.member, 'GET', '/api/games?scope=x')).status).toBe(400)
  })

  it('詳細: 権限の印、これからの回(すべて)、過去の回(直近5件とカーソル)、通知の項目はGM・管理者だけ', async () => {
    const who = await actors()
    const id = await newGame(who)
    const open = async (me: Me) => json(await call(me, 'GET', `/api/games/${id}`))

    // 過去の回は、DBに直接入れる(APIでは、過去の日付の回を作れない)
    for (let day = 1; day <= 7; day += 1) {
      const date = `2026-12-${String(day).padStart(2, '0')}`
      await env.DB.prepare(
        `INSERT INTO game_sessions (id, game_id, date, day_or_night, start_at, audience, created_at)
         VALUES (?1, ?2, ?3, 'night', ?4, 'all', 0)`,
      )
        .bind(`past-${day}`, id, date, at(date, '21:00'))
        .run()
    }
    await call(who.gm, 'POST', `/api/games/${id}/sessions`, session())
    await call(
      who.gm,
      'POST',
      `/api/games/${id}/sessions`,
      session({ date: '2026-12-12', startTime: '21:00', notifyHour: 9 }),
    )

    const asGm = await open(who.gm)
    expect(asGm.permissions).toEqual({ canEdit: true, canManageSessions: true })
    expect(asGm.upcomingSessions.map((s: { date: string }) => s.date)).toEqual([
      '2026-12-12',
      '2026-12-20',
    ])
    expect(asGm.upcomingSessions[0].notifyState).toBe('none') // 9:00は、すでに過去
    expect(asGm.upcomingSessions[1].notifyState).toBe('pending')
    expect(asGm.pastSessions.items.map((s: { id: string }) => s.id)).toEqual([
      'past-7',
      'past-6',
      'past-5',
      'past-4',
      'past-3',
    ])
    expect(asGm.pastSessions.nextCursor).toBeTruthy()

    const more = await json(
      await call(
        who.gm,
        'GET',
        `/api/games/${id}/sessions?before=${encodeURIComponent(asGm.pastSessions.nextCursor)}&limit=5`,
      ),
    )
    expect(more.items.map((s: { id: string }) => s.id)).toEqual(['past-2', 'past-1'])
    expect(more.nextCursor).toBeNull()
    expect((await call(who.gm, 'GET', `/api/games/${id}/sessions?before=zzz`)).status).toBe(400)

    const asMember = await open(who.member)
    expect(asMember.permissions).toEqual({ canEdit: false, canManageSessions: false })
    expect(asMember.upcomingSessions[1]).toMatchObject({ notifyAt: null, notifyState: null })
    expect((await open(who.admin)).permissions.canEdit).toBe(true)
    expect((await call(who.member, 'GET', '/api/games/nope')).status).toBe(404)
  })
})

describe('卓の編集・メンバー・削除', () => {
  it('GMは、名前・状態を変えられる。終了で ended_at、進行中に戻すと空になる。変更前後を記録', async () => {
    const who = await actors()
    const id = await newGame(who)
    const ended = await call(who.gm, 'PATCH', `/api/games/${id}`, {
      name: '新しい名前',
      status: 'ended',
    })
    expect(ended.status).toBe(200)
    // 進行中 → 終了だが、通知先が未設定なので投稿しない
    expect(await json(ended)).toEqual({ notice: 'skipped' })
    let row = await env.DB.prepare('SELECT name, status, ended_at FROM games WHERE id = ?1')
      .bind(id)
      .first<{
        name: string
        status: string
        ended_at: number | null
      }>()
    expect(row).toMatchObject({ name: '新しい名前', status: 'ended' })
    expect(row!.ended_at).toBe(at('2026-12-12', '10:00'))
    await call(who.gm, 'PATCH', `/api/games/${id}`, {
      status: 'active',
      notifyChannelId: MOCK_THREADS[0]!.id,
    })
    row = await env.DB.prepare('SELECT name, status, ended_at FROM games WHERE id = ?1')
      .bind(id)
      .first()
    expect(row).toMatchObject({ status: 'active', ended_at: null })
    expect((await json(await call(who.gm, 'GET', `/api/games/${id}`))).notify).toEqual({
      channelId: MOCK_THREADS[0]!.id,
    })
    await call(who.gm, 'PATCH', `/api/games/${id}`, { notifyChannelId: null })
    expect((await json(await call(who.gm, 'GET', `/api/games/${id}`))).notify).toBeNull()
    expect((await call(who.gm, 'PATCH', `/api/games/${id}`, {})).status).toBe(400)
  })

  it('GM・管理者以外は、編集・メンバー・削除・回の操作ができない(403)。管理者は、by_admin つきでできる', async () => {
    const who = await actors()
    const id = await newGame(who)
    expect((await call(who.member, 'PATCH', `/api/games/${id}`, { name: 'x' })).status).toBe(403)
    expect(
      (await call(who.member, 'PUT', `/api/games/${id}/members`, { userIds: [who.gm.userId] }))
        .status,
    ).toBe(403)
    expect((await call(who.member, 'POST', `/api/games/${id}/sessions`, session())).status).toBe(
      403,
    )
    expect(
      (await call(who.member, 'POST', `/api/games/${id}/sessions/preview`, session())).status,
    ).toBe(403)
    expect((await call(who.member, 'DELETE', `/api/games/${id}`)).status).toBe(403)

    expect(
      (await call(who.admin, 'PATCH', `/api/games/${id}`, { name: '管理者が変更' })).status,
    ).toBe(200)
    expect((await auditActions()).at(-1)).toEqual({ action: 'game.update', by_admin: 1 })
  })

  it('GMの変更は、管理者だけ。新しいGMは、メンバーに加わり、以前のGMは残る', async () => {
    const who = await actors()
    const id = await newGame(who, '卓A', [])
    expect(
      (await call(who.gm, 'PATCH', `/api/games/${id}`, { gmUserId: who.member.userId })).status,
    ).toBe(403)
    expect(
      (await call(who.admin, 'PATCH', `/api/games/${id}`, { gmUserId: who.member.userId })).status,
    ).toBe(200)
    const detail = await json(await call(who.admin, 'GET', `/api/games/${id}`))
    expect(detail.gm.id).toBe(who.member.userId)
    expect(detail.members.map((m: { id: string }) => m.id).sort()).toEqual(
      [who.gm.userId, who.member.userId].sort(),
    )
    expect(
      (await call(who.admin, 'PATCH', `/api/games/${id}`, { gmUserId: 'no-such-user' })).status,
    ).toBe(400)
  })

  it('メンバーの置き換え: GMは外せない。外れた人は、限定の回の参加者からも外れる', async () => {
    const who = await actors()
    const id = await newGame(who, '卓A', [who.member.userId, who.junior.userId])
    await call(
      who.gm,
      'POST',
      `/api/games/${id}/sessions`,
      session({
        audience: 'selected',
        memberIds: [who.member.userId, who.junior.userId],
      }),
    )

    const noGm = await call(who.gm, 'PUT', `/api/games/${id}/members`, {
      userIds: [who.member.userId],
    })
    expect(noGm.status).toBe(400)
    expect((await json(noGm)).error.code).toBe('gm_required')
    expect(
      (
        await call(who.gm, 'PUT', `/api/games/${id}/members`, {
          userIds: [who.gm.userId, 'no-such-user'],
        })
      ).status,
    ).toBe(400)

    const res = await call(who.gm, 'PUT', `/api/games/${id}/members`, {
      userIds: [who.gm.userId, who.member.userId],
    })
    expect(await json(res)).toEqual({ memberCount: 2 })
    const detail = await json(await call(who.gm, 'GET', `/api/games/${id}`))
    expect(detail.upcomingSessions[0].participants.map((p: { id: string }) => p.id).sort()).toEqual(
      [who.gm.userId, who.member.userId].sort(),
    )
  })

  it('削除: 回とメンバーも消える(204)。存在しない卓は404', async () => {
    const who = await actors()
    const id = await newGame(who)
    await call(who.gm, 'POST', `/api/games/${id}/sessions`, session())
    expect((await call(who.gm, 'DELETE', `/api/games/${id}`)).status).toBe(204)
    for (const table of ['games', 'game_members', 'game_sessions']) {
      const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>()
      expect(row!.n).toBe(0)
    }
    expect((await call(who.gm, 'DELETE', `/api/games/${id}`)).status).toBe(404)
  })
})

describe('回の作成・変更・取消', () => {
  it('作成: 昼夜と通知日時を計算する(夜21:00、通知11時 → 当日11:00)。全員の回の参加者は null', async () => {
    const who = await actors()
    const id = await newGame(who)
    const res = await call(who.gm, 'POST', `/api/games/${id}/sessions`, session())
    expect(res.status).toBe(201)
    const body = await json(res)
    expect(body.notice).toBe('skipped')
    expect(body.session).toMatchObject({
      gameId: id,
      date: '2026-12-20',
      period: 'night',
      startAt: at('2026-12-20', '21:00'),
      audience: 'all',
      participants: null,
      notifyAt: at('2026-12-20', '11:00'),
      notifyState: 'pending',
    })
    expect((await auditActions()).at(-1)).toEqual({ action: 'session.create', by_admin: 0 })
  })

  it('開始時刻が昼夜を決める(18:59は昼、19:00は夜、深夜は、その日の昼)。通知しない(null)なら、通知なし', async () => {
    const who = await actors()
    const id = await newGame(who)
    const make = async (date: string, startTime: string, extra = {}) =>
      (
        await json(
          await call(
            who.gm,
            'POST',
            `/api/games/${id}/sessions`,
            session({ date, startTime, ...extra }),
          ),
        )
      ).session
    expect((await make('2026-12-21', '18:59')).period).toBe('day')
    expect((await make('2026-12-22', '19:00')).period).toBe('night')
    const late = await make('2026-12-23', '01:00')
    expect(late).toMatchObject({
      date: '2026-12-23',
      period: 'day',
      notifyAt: at('2026-12-22', '23:00'),
    })
    expect(await make('2026-12-24', '13:00', { notifyHour: null })).toMatchObject({
      notifyAt: null,
      notifyState: 'none',
    })
  })

  it('限定の回: 卓のメンバーから選ぶ。GMは必ず含まれる。メンバーでない人、空の選択は400', async () => {
    const who = await actors()
    const id = await newGame(who)
    const res = await call(
      who.gm,
      'POST',
      `/api/games/${id}/sessions`,
      session({
        audience: 'selected',
        memberIds: [who.member.userId],
      }),
    )
    const participants = (await json(res)).session.participants as { id: string }[]
    expect(participants.map((p) => p.id).sort()).toEqual([who.gm.userId, who.member.userId].sort())
    const outsider = await call(
      who.gm,
      'POST',
      `/api/games/${id}/sessions`,
      session({
        date: '2026-12-21',
        audience: 'selected',
        memberIds: [who.junior.userId],
      }),
    )
    expect(outsider.status).toBe(400)
    // GM自身が、自動で含まれるので、空の選択でも作れる(参加者はGMだけ)
    const gmOnly = await call(
      who.gm,
      'POST',
      `/api/games/${id}/sessions`,
      session({ date: '2026-12-22', audience: 'selected' }),
    )
    expect((await json(gmOnly)).session.participants).toHaveLength(1)
  })

  it('検証: 過去の日付・翌月末より先は out_of_range、開始日時が現在以前は400、同じ枠は slot_taken(409)', async () => {
    const who = await actors()
    const id = await newGame(who)
    const post = (body: unknown) => call(who.gm, 'POST', `/api/games/${id}/sessions`, body)
    for (const date of ['2026-12-11', '2027-02-01']) {
      const res = await post(session({ date }))
      expect(res.status).toBe(400)
      expect((await json(res)).error.code).toBe('out_of_range')
    }
    expect((await post(session({ date: '2026-12-12', startTime: '09:59' }))).status).toBe(400)
    expect((await post(session({ startTime: '25:00' }))).status).toBe(400)
    expect((await post(session({ notifyHour: 24 }))).status).toBe(400)
    expect((await post(session({ extra: 1 }))).status).toBe(400)

    expect((await post(session())).status).toBe(201)
    const taken = await post(session({ startTime: '22:00' })) // 同じ日の夜
    expect(taken.status).toBe(409)
    expect((await json(taken)).error.code).toBe('slot_taken')
    expect((await post(session({ startTime: '13:00' }))).status).toBe(201) // 昼は、別の枠
  })

  it('変更: 開始日時を変えると、昼夜と通知日時を再計算し、通知の状態をリセット。通知時刻は引き継ぐ', async () => {
    const who = await actors()
    const id = await newGame(who)
    const created = (
      await json(
        await call(who.gm, 'POST', `/api/games/${id}/sessions`, session({ notifyHour: 15 })),
      )
    ).session
    // 通知済みにしておく
    await env.DB.prepare(
      `UPDATE game_sessions SET notified_at = 1, notify_attempts = 1 WHERE id = ?1`,
    )
      .bind(created.id)
      .run()

    const res = await call(who.gm, 'PATCH', `/api/games/${id}/sessions/${created.id}`, {
      date: '2026-12-21',
      startTime: '13:00',
    })
    expect(res.status).toBe(200)
    const changed = (await json(res)).session
    expect(changed).toMatchObject({
      date: '2026-12-21',
      period: 'day',
      startAt: at('2026-12-21', '13:00'),
      // 通知時刻15時は、開始(13:00)以降 → 12時間遡る → 前日の15:00 - 12h = 03:00
      notifyAt: at('2026-12-21', '03:00'),
      notifyState: 'pending',
    })
    const row = await env.DB.prepare(
      'SELECT notified_at, notify_attempts FROM game_sessions WHERE id = ?1',
    )
      .bind(created.id)
      .first()
    expect(row).toEqual({ notified_at: null, notify_attempts: 0 })
    expect((await auditActions()).at(-1)).toEqual({ action: 'session.update', by_admin: 0 })
  })

  it('変更: 参加者だけの変更は、通知の状態を変えない。通知時刻だけ変えると、再計算してリセット', async () => {
    const who = await actors()
    const id = await newGame(who)
    const created = (await json(await call(who.gm, 'POST', `/api/games/${id}/sessions`, session())))
      .session
    await env.DB.prepare(
      `UPDATE game_sessions SET notified_at = 1, notify_attempts = 1 WHERE id = ?1`,
    )
      .bind(created.id)
      .run()

    const url = `/api/games/${id}/sessions/${created.id}`
    const toSelected = (
      await json(
        await call(who.gm, 'PATCH', url, { audience: 'selected', memberIds: [who.member.userId] }),
      )
    ).session
    expect(toSelected.audience).toBe('selected')
    expect(toSelected.notifyState).toBe('sent')

    const back = (await json(await call(who.gm, 'PATCH', url, { audience: 'all' }))).session
    expect(back.participants).toBeNull()
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM session_members').first<{ n: number }>())!.n,
    ).toBe(0)

    const hour = (await json(await call(who.gm, 'PATCH', url, { notifyHour: 9 }))).session
    expect(hour).toMatchObject({ notifyAt: at('2026-12-20', '09:00'), notifyState: 'pending' })
    expect(
      (await json(await call(who.gm, 'PATCH', url, { notifyHour: null }))).session.notifyState,
    ).toBe('none')
  })

  it('変更: 別の回がある枠への移動は slot_taken。存在しない回は404', async () => {
    const who = await actors()
    const id = await newGame(who)
    await call(who.gm, 'POST', `/api/games/${id}/sessions`, session({ date: '2026-12-21' }))
    const other = (await json(await call(who.gm, 'POST', `/api/games/${id}/sessions`, session())))
      .session
    const res = await call(who.gm, 'PATCH', `/api/games/${id}/sessions/${other.id}`, {
      date: '2026-12-21',
    })
    expect(res.status).toBe(409)
    expect(
      (await call(who.gm, 'PATCH', `/api/games/${id}/sessions/nope`, { date: '2026-12-22' }))
        .status,
    ).toBe(404)
    expect((await call(who.gm, 'PATCH', `/api/games/${id}/sessions/${other.id}`, {})).status).toBe(
      400,
    )
    // 別の卓の回は、この卓のURLでは触れない
    const game2 = await newGame(who, '卓B')
    expect(
      (
        await call(who.gm, 'PATCH', `/api/games/${game2}/sessions/${other.id}`, {
          date: '2026-12-22',
        })
      ).status,
    ).toBe(404)
  })

  it('取消: 行を削除する(notice は skipped)。操作ログに残る', async () => {
    const who = await actors()
    const id = await newGame(who)
    const created = (await json(await call(who.gm, 'POST', `/api/games/${id}/sessions`, session())))
      .session
    const res = await call(who.gm, 'DELETE', `/api/games/${id}/sessions/${created.id}?notice=false`)
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({ notice: 'skipped' })
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM game_sessions').first<{ n: number }>())!.n,
    ).toBe(0)
    expect((await auditActions()).at(-1)).toEqual({ action: 'session.delete', by_admin: 0 })
    expect((await call(who.gm, 'DELETE', `/api/games/${id}/sessions/${created.id}`)).status).toBe(
      404,
    )
  })
})

describe('確定前の確認(preview)', () => {
  it('参加者だけを対象に、×・予定が重なる人(卓名つき)・未入力の人を返す。何も保存しない', async () => {
    const who = await actors()
    const id = await newGame(who, '卓A', [who.member.userId, who.junior.userId])
    // 夜: 一般さんは×、下位さんは別の卓の回がある。GMは未入力
    await call(who.member, 'PATCH', '/api/me/schedule/2026-12-20', { nightStatus: 'ng' })
    await call(who.junior, 'PATCH', '/api/me/schedule/2026-12-20', { nightStatus: 'ok' })
    const other = await newGame(who, '別の卓', [who.junior.userId])
    await call(who.gm, 'POST', `/api/games/${other}/sessions`, session())

    const res = await call(who.gm, 'POST', `/api/games/${id}/sessions/preview`, session())
    expect(res.status).toBe(200)
    const body = await json(res)
    expect(body).toMatchObject({
      startAt: at('2026-12-20', '21:00'),
      period: 'night',
      notifyAt: at('2026-12-20', '11:00'),
    })
    expect(body.participants).toHaveLength(3)
    expect(body.warnings.unavailable.map((u: { id: string }) => u.id)).toEqual([who.member.userId])
    // 別の卓(GMと下位さんが参加)の回と、重なる
    expect(
      body.warnings.conflicts
        .map((w: { user: { id: string }; gameName: string }) => [w.user.id, w.gameName])
        .sort(),
    ).toEqual(
      [
        [who.gm.userId, '別の卓'],
        [who.junior.userId, '別の卓'],
      ].sort(),
    )
    expect(body.warnings.unanswered.map((u: { id: string }) => u.id)).toEqual([who.gm.userId])
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM game_sessions WHERE game_id = ?1')
        .bind(id)
        .first<{ n: number }>())!.n,
    ).toBe(0)

    // 限定の回は、選んだ人だけが対象
    const selected = await json(
      await call(
        who.gm,
        'POST',
        `/api/games/${id}/sessions/preview`,
        session({
          audience: 'selected',
          memberIds: [who.junior.userId],
        }),
      ),
    )
    expect(selected.participants.map((p: { id: string }) => p.id).sort()).toEqual(
      [who.gm.userId, who.junior.userId].sort(),
    )
    expect(selected.warnings.unavailable).toEqual([])
    expect(selected.warnings.conflicts).toHaveLength(2)
  })
})

describe('空き状況とカレンダー', () => {
  it('空き状況: メンバーの予定・ロック(別の卓も)・この卓の回。誰でも、他の卓も見られる', async () => {
    const who = await actors()
    const id = await newGame(who)
    await call(who.member, 'PATCH', '/api/me/schedule/2026-12-20', {
      dayStatus: 'ok',
      nightNote: '遅れるかも',
    })
    const other = await newGame(who, '別の卓', [who.member.userId])
    await call(who.gm, 'POST', `/api/games/${other}/sessions`, session({ date: '2026-12-21' }))
    await call(who.gm, 'POST', `/api/games/${id}/sessions`, session({ date: '2026-12-22' }))

    const res = await call(who.junior, 'GET', `/api/games/${id}/availability`)
    expect(res.status).toBe(200)
    const body = await json(res)
    const member = body.members.find(
      (m: { user: { id: string } }) => m.user.id === who.member.userId,
    )
    expect(member.entries).toEqual([
      {
        date: '2026-12-20',
        dayStatus: 'ok',
        dayNote: null,
        nightStatus: null,
        nightNote: '遅れるかも',
      },
    ])
    expect(member.locks).toEqual([
      { date: '2026-12-21', period: 'night', gameId: other, gameName: '別の卓' },
      { date: '2026-12-22', period: 'night', gameId: id, gameName: '卓A' },
    ])
    expect(body.members).toHaveLength(2)
    expect(body.sessions.map((s: { date: string }) => s.date)).toEqual(['2026-12-22'])
    expect(body.sessions[0].notifyAt).toBeNull() // GM・管理者以外には、通知の項目を返さない

    const range = await call(
      who.junior,
      'GET',
      `/api/games/${id}/availability?from=2026-12-21&to=2026-12-21`,
    )
    expect((await json(range)).sessions).toEqual([])
    expect(
      (await call(who.junior, 'GET', `/api/games/${id}/availability?from=2026-12-01&to=2027-03-04`))
        .status,
    ).toBe(400)
  })

  it('限定の回のロックは、参加者本人の枠だけ。ただし、回の存在は、全員に見える', async () => {
    const who = await actors()
    const id = await newGame(who, '卓A', [who.member.userId, who.junior.userId])
    await call(
      who.gm,
      'POST',
      `/api/games/${id}/sessions`,
      session({ audience: 'selected', memberIds: [who.member.userId] }),
    )
    const body = await json(await call(who.junior, 'GET', `/api/games/${id}/availability`))
    const locksOf = (userId: string) =>
      body.members.find((m: { user: { id: string } }) => m.user.id === userId).locks.length
    expect(locksOf(who.member.userId)).toBe(1)
    expect(locksOf(who.gm.userId)).toBe(1)
    expect(locksOf(who.junior.userId)).toBe(0)
    expect(body.sessions).toHaveLength(1)
  })

  it('カレンダー: 進行中の卓の回(限定の回も)。自分が参加する回に印。期間は93日まで', async () => {
    const who = await actors()
    const id = await newGame(who)
    const ended = await newGame(who, '終わった卓', [])
    await call(who.gm, 'POST', `/api/games/${id}/sessions`, session())
    await call(
      who.gm,
      'POST',
      `/api/games/${id}/sessions`,
      session({ date: '2026-12-21', audience: 'selected' }),
    )
    await call(who.gm, 'POST', `/api/games/${ended}/sessions`, session({ date: '2026-12-22' }))
    await call(who.gm, 'PATCH', `/api/games/${ended}`, { status: 'ended' })

    const month = async (me: Me) =>
      (await json(await call(me, 'GET', '/api/calendar?from=2026-12-01&to=2026-12-31')))
        .sessions as {
        date: string
        gameName: string
        isParticipant: boolean
      }[]
    expect((await month(who.member)).map((s) => [s.date, s.gameName, s.isParticipant])).toEqual([
      ['2026-12-20', '卓A', true],
      ['2026-12-21', '卓A', false], // 限定の回(一般さんは不参加)も見える
    ])
    expect((await month(who.junior)).map((s) => s.isParticipant)).toEqual([false, false])
    // 参加者(メンバー)も返る。「全員」の回は卓のメンバー、限定の回は選ばれた人
    const members = async (me: Me) =>
      (
        (await json(await call(me, 'GET', '/api/calendar?from=2026-12-01&to=2026-12-31')))
          .sessions as { members: unknown[] }[]
      ).map((s) => s.members.length)
    expect((await members(who.member))[0]).toBeGreaterThan(0)
    expect(
      (await call(who.member, 'GET', '/api/calendar?from=2026-12-01&to=2027-03-04')).status,
    ).toBe(400)
    expect((await call(who.member, 'GET', '/api/calendar?from=2026-12-01')).status).toBe(400)
  })
})
