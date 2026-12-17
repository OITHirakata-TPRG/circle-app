import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, parseDate, todayJst } from '../src/shared/time'
import { findUserByDiscordId } from '../src/worker/db/users'
import { MOCK_GUILD_ID, MOCK_MEMBERS, MOCK_THREADS } from '../src/worker/dev/fixtures'
import { handleInteraction } from '../src/worker/interactions/handle'
import { resolveAddDate } from '../src/worker/interactions/main/date'
import type {
  CommandOption,
  Interaction,
  InteractionResponse,
} from '../src/worker/interactions/types'
import app from '../src/worker/app'
import { loginWithDiscordId } from '../src/worker/services/auth'
import type { Deps } from '../src/worker/services/deps'
import { createGame } from '../src/worker/services/games'
import { createSession } from '../src/worker/services/sessions'
import type { DbUser } from '../src/worker/services/sync-plan'
import { findUserById } from '../src/worker/db/users'
import { makeDeps, NOW, resetDb, testDiscord, testEnv } from './helpers'

beforeEach(resetDb)

const [ADMIN, GM, MEMBER, , NO_RANK] = MOCK_MEMBERS
const THREAD = MOCK_THREADS[0]!.id
const OTHER_THREAD = MOCK_THREADS[1]!.id
const today = todayJst(NOW)
const day3 = addDays(today, 3)

type Opts = Record<string, string | number>
function interaction(
  member: (typeof MOCK_MEMBERS)[number] | undefined,
  name: string,
  options: Opts = {},
  patch: Partial<Interaction> = {},
): Interaction {
  const list: CommandOption[] = Object.entries(options).map(([key, value]) => ({
    name: key,
    type: typeof value === 'number' ? 4 : 3,
    value,
  }))
  return {
    id: '1',
    type: 2,
    application_id: '10',
    token: 'tok',
    guild_id: MOCK_GUILD_ID,
    channel_id: THREAD,
    member: member && { user: member.user, nick: member.nick, roles: member.roles },
    data: { name, options: list },
    ...patch,
  }
}

/** 実行し、「処理中」のあとの結果(あれば)まで待つ */
async function run(deps: Deps, input: Interaction) {
  const pending: Promise<unknown>[] = []
  const response = await handleInteraction({
    deps,
    bot: 'main',
    interaction: input,
    origin: 'https://example.test',
    defer: (work) => pending.push(work),
  })
  await Promise.all(pending)
  return response
}

function contentOf(response: InteractionResponse): string {
  return String(response.data?.content ?? '')
}

async function userOf(discordId: string): Promise<DbUser> {
  const { userId } = await loginWithDiscordId(makeDeps(testDiscord().client), discordId, undefined)
  return (await findUserById(env.DB, userId))!
}

/** GMが、GMと一般さんの卓を作る */
async function setup(deps: Deps, notifyChannelId: string | null = THREAD) {
  const gm = await userOf(GM!.user.id)
  const member = await userOf(MEMBER!.user.id)
  const { id } = await createGame(deps, gm, {
    name: '卓A',
    notifyChannelId,
    memberIds: [member.id],
  })
  return { gm, member, gameId: id }
}

describe('/add の日付', () => {
  it('省略した月は今月。過ぎていれば、来月の同じ日(指定した月なら来年)', () => {
    expect(resolveAddDate('2026-12-10', 20)).toEqual({ date: '2026-12-20' })
    expect(resolveAddDate('2026-12-10', 5)).toEqual({ date: '2027-01-05' })
    expect(resolveAddDate('2026-12-10', 5, 12)).toEqual({ error: 'out_of_range' }) // 来年の12月は範囲外
    expect(resolveAddDate('2026-12-10', 5, 1)).toEqual({ date: '2027-01-05' })
    expect(resolveAddDate('2026-12-10', 10)).toEqual({ date: '2026-12-10' }) // 今日
  })

  it('実在しない日付と、来月末より先は、エラー', () => {
    expect(resolveAddDate('2026-12-10', 31, 2)).toEqual({ error: 'invalid' })
    expect(resolveAddDate('2026-01-31', 15, 3)).toEqual({ error: 'out_of_range' })
    // 今月が31日まであり、来月に同じ日がない
    expect(resolveAddDate('2026-01-20', 30, 1)).toEqual({ date: '2026-01-30' })
    expect(resolveAddDate('2026-01-31', 30)).toEqual({ error: 'invalid' }) // 2月30日
  })
})

describe('署名の検証(/interactions/*)', () => {
  async function keyPair() {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair
    const raw = new Uint8Array(
      (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer,
    )
    const hex = [...raw].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return { pair, hex }
  }
  async function post(
    bot: string,
    body: string,
    headers: Record<string, string>,
    vars: Record<string, string>,
  ) {
    return app.request(
      `http://localhost/interactions/${bot}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body },
      testEnv(vars),
    )
  }
  async function signed(body: string, pair: CryptoKeyPair) {
    const timestamp = String(NOW)
    const signature = new Uint8Array(
      await crypto.subtle.sign(
        { name: 'Ed25519' },
        pair.privateKey,
        new TextEncoder().encode(timestamp + body),
      ),
    )
    return {
      'X-Signature-Ed25519': [...signature]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join(''),
      'X-Signature-Timestamp': timestamp,
    }
  }

  it('正しい署名なら、PINGにPONGを返す。違う署名・ヘッダーなし・鍵の未設定は、401', async () => {
    const { pair, hex } = await keyPair()
    const other = await keyPair()
    const body = JSON.stringify({ type: 1 })
    const vars = { DISCORD_PUBLIC_KEY_MAIN: hex }

    const ok = await post('main', body, await signed(body, pair), vars)
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ type: 1 })

    expect((await post('main', body, await signed(body, other.pair), vars)).status).toBe(401)
    expect((await post('main', body, {}, vars)).status).toBe(401)
    expect((await post('roles', body, await signed(body, pair), vars)).status).toBe(401)
    expect((await post('nobody', body, await signed(body, pair), vars)).status).toBe(404)
  })

  it('DISABLE_BOT_ROLES / DISABLE_BOT_DICE が 1 のBotは、正しい署名でも404。ほかのBotは、動く', async () => {
    const { pair, hex } = await keyPair()
    const body = JSON.stringify({ type: 1 })
    const keys = {
      DISCORD_PUBLIC_KEY_MAIN: hex,
      DISCORD_PUBLIC_KEY_ROLES: hex,
      DISCORD_PUBLIC_KEY_DICE: hex,
    }
    const headers = await signed(body, pair)

    expect((await post('roles', body, headers, keys)).status).toBe(200)
    expect((await post('dice', body, headers, keys)).status).toBe(200)

    const noRoles = { ...keys, DISABLE_BOT_ROLES: '1' }
    expect((await post('roles', body, headers, noRoles)).status).toBe(404)
    expect((await post('dice', body, headers, noRoles)).status).toBe(200)
    expect((await post('main', body, headers, noRoles)).status).toBe(200)

    const noDice = { ...keys, DISABLE_BOT_DICE: '1' }
    expect((await post('dice', body, headers, noDice)).status).toBe(404)
    expect((await post('roles', body, headers, noDice)).status).toBe(200)
  })
})

describe('共通', () => {
  it('対象のサーバーでなければ、拒否する', async () => {
    const deps = makeDeps(testDiscord().client)
    const response = await run(deps, interaction(GM, 'help', {}, { guild_id: '1' }))
    expect(contentOf(response)).toBe('このサーバーでは使えません')
  })

  it('/help は、Components V2で、公開で返す(通知は抑える。サイトのURL入り)', async () => {
    const response = await run(makeDeps(testDiscord().client), interaction(MEMBER, 'help'))
    expect(response.data?.flags).toBe(32768 | 4096)
    expect(JSON.stringify(response.data)).toContain('https://example.test')
  })
})

describe('/table', () => {
  it('卓のスレッドの中なら、そのスレッドが通知先。実行者がGMとメンバーになり、行がなければ作られる', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    const response = await run(deps, interaction(GM, 'table', { name: '新しい卓' }))
    expect(response.type).toBe(5) // 処理中
    expect(edits).toHaveLength(1)
    expect(edits[0]).toContain('卓「新しい卓」を作成しました')
    expect(edits[0]).toContain(`通知先: <#${THREAD}>`)
    expect(edits[0]).toContain('https://example.test/games/')

    const user = await findUserByDiscordId(env.DB, GM!.user.id)
    expect(user).not.toBeNull()
    expect(user!.term).toBeNull() // 期は、リクエストから分からない
    const game = await env.DB.prepare('SELECT gm_user_id, notify_channel_id FROM games').first<{
      gm_user_id: string
      notify_channel_id: string
    }>()
    expect(game).toEqual({ gm_user_id: user!.id, notify_channel_id: THREAD })
    const audit = await env.DB.prepare('SELECT source FROM audit_logs').first<{ source: string }>()
    expect(audit?.source).toBe('discord')
  })

  it('スレッドでないチャンネルでは、通知先なしで作る。無効な通知先の明示は、エラー', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    await run(deps, interaction(GM, 'table', { name: '卓B' }, { channel_id: '12345' }))
    expect(edits[0]).toContain('通知先は未設定です。Webで設定してください。')

    await run(deps, interaction(GM, 'table', { name: '卓C', channel: '12345' }))
    expect(edits[1]).toContain('通知先に指定できないスレッドです')
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM games').first<{ n: number }>()
    expect(count?.n).toBe(1)
  })

  it('利用資格のない人は、作れない', async () => {
    const { client, edits } = testDiscord()
    await run(makeDeps(client), interaction(NO_RANK, 'table', { name: '卓D' }))
    expect(edits[0]).toBe('この操作を行う権限がありません')
    expect(await findUserByDiscordId(env.DB, NO_RANK!.user.id)).toBeNull()
  })
})

describe('/add', () => {
  const date = parseDate(day3)!
  const args = { day: date.day, month: date.month, hour: 21, minute: 0 }

  it('GMが、卓のスレッドの中で確定できる。確定の通知が、メンション付きで、スレッドに届く', async () => {
    const { client, posts, edits } = testDiscord()
    const deps = makeDeps(client)
    const { gameId } = await setup(deps)
    await run(deps, interaction(GM, 'add', args))
    expect(edits[0]).toMatch(/^### 予定を確定しました\n.*21:00〜 ー 卓A\n通知時間 : .+/)
    expect(posts).toHaveLength(1)
    expect(posts[0]!.channelId).toBe(THREAD)
    expect(posts[0]!.mentionUserIds).toEqual(expect.arrayContaining([GM!.user.id, MEMBER!.user.id]))
    const row = await env.DB.prepare('SELECT audience FROM game_sessions WHERE game_id = ?1')
      .bind(gameId)
      .first<{ audience: string }>()
    expect(row?.audience).toBe('all')
  })

  it('スレッドの外・GMでない人・同じ枠・範囲外は、それぞれの文言で断る', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    await setup(deps)

    await run(deps, interaction(GM, 'add', args, { channel_id: OTHER_THREAD }))
    expect(edits.at(-1)).toBe('このコマンドは、卓のスレッドの中で実行してください')

    await run(deps, interaction(MEMBER, 'add', args))
    expect(edits.at(-1)).toBe('このスレッドに、あなたがGMの卓がありません')

    await run(deps, interaction(GM, 'add', args))
    await run(deps, interaction(GM, 'add', { ...args, hour: 20 })) // 同じ日の夜
    expect(edits.at(-1)).toBe('この日の同じ時間帯に、すでにこの卓の予定があります')

    await run(deps, interaction(GM, 'add', { day: 5, month: 6, hour: 21 }))
    expect(edits.at(-1)).toBe('指定できるのは、今日から来月末までです')
    await run(deps, interaction(GM, 'add', { day: 31, month: 2, hour: 21 }))
    expect(edits.at(-1)).toBe('日付が正しくありません')
  })

  it('管理者は、GMでない卓にも確定できる(ロールは、リクエストの値を信じる)。複数の卓があれば、table が必要', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    const { gameId } = await setup(deps)
    await run(deps, interaction(ADMIN, 'add', args))
    expect(edits.at(-1)).toMatch(/^### 予定を確定しました/)

    const gm = await userOf(GM!.user.id)
    await createGame(deps, gm, { name: '卓B', notifyChannelId: THREAD })
    await run(
      deps,
      interaction(GM, 'add', {
        ...args,
        day: parseDate(addDays(today, 5))!.day,
        month: parseDate(addDays(today, 5))!.month,
      }),
    )
    expect(edits.at(-1)).toBe('このスレッドには複数の卓があります。table で卓を選んでください')
    await run(
      deps,
      interaction(GM, 'add', {
        ...args,
        day: parseDate(addDays(today, 5))!.day,
        month: parseDate(addDays(today, 5))!.month,
        table: gameId,
      }),
    )
    expect(edits.at(-1)).toMatch(/^### 予定を確定しました/)
  })

  it('通知の送信に失敗しても、確定はされ、手動での通知を促す', async () => {
    const { client, edits } = testDiscord({
      postMessage: async () => {
        throw new Error('down')
      },
    })
    const deps = makeDeps(client)
    await setup(deps)
    await run(deps, interaction(GM, 'add', args))
    expect(edits[0]).toContain(
      '予定は確定しましたが通知の送信に失敗しました\n手動でお知らせください',
    )
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM game_sessions').first<{
      n: number
    }>()
    expect(count?.n).toBe(1)
  })
})

describe('/remove', () => {
  async function withSession(deps: Deps) {
    const base = await setup(deps)
    const { session } = await createSession(deps, base.gm, base.gameId, {
      date: day3,
      startTime: '21:00',
      notice: false,
    })
    return { ...base, sessionId: session.id }
  }

  it('候補には、実行者がGMの回だけが出る(管理者はすべて)。取り消すと、取消の通知が届く', async () => {
    const { client, posts, edits } = testDiscord()
    const deps = makeDeps(client)
    const { sessionId } = await withSession(deps)

    const focus = (member: typeof GM) =>
      interaction(
        member,
        'remove',
        {},
        {
          type: 4,
          data: {
            name: 'remove',
            options: [{ name: 'session', type: 3, value: '', focused: true }],
          },
        },
      )
    const gmChoices = (await run(deps, focus(GM))).data?.choices as {
      name: string
      value: string
    }[]
    expect(gmChoices).toHaveLength(1)
    expect(gmChoices[0]!.value).toBe(sessionId)
    expect(gmChoices[0]!.name).toMatch(/^卓A \d+\/\d+\(.\) 21:00$/)
    expect((await run(deps, focus(MEMBER))).data?.choices).toEqual([])
    expect((await run(deps, focus(ADMIN))).data?.choices).toHaveLength(1)

    await run(deps, interaction(GM, 'remove', { session: sessionId }))
    expect(edits[0]).toMatch(/^### 予定を取り消しました\n.*21:00〜 ー 卓A$/)
    expect(posts).toHaveLength(1)
    expect(posts[0]!.content).toContain('卓予定を取り消しました')
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM game_sessions').first<{
      n: number
    }>()
    expect(count?.n).toBe(0)
  })

  it('GMでない人が、回のIDを偽造しても、取り消せない', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    const { sessionId } = await withSession(deps)
    await run(deps, interaction(MEMBER, 'remove', { session: sessionId }))
    expect(edits[0]).toBe('この操作を行う権限がありません')
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM game_sessions').first<{
      n: number
    }>()
    expect(count?.n).toBe(1)
    await run(deps, interaction(GM, 'remove', { session: 'no-such-id' }))
    expect(edits[1]).toBe('予定が見つかりませんでした')
  })
})

describe('/end-table', () => {
  it('卓を終了にする。操作ログには、Discordからの操作として残る。スレッドへの告知はしない', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gameId } = await setup(deps)
    const response = await run(deps, interaction(GM, 'end-table'))
    expect(contentOf(response)).toContain('卓「卓A」を終了卓にしました')
    const game = await env.DB.prepare('SELECT status, ended_at FROM games WHERE id = ?1')
      .bind(gameId)
      .first<{ status: string; ended_at: number }>()
    expect(game).toEqual({ status: 'ended', ended_at: NOW })
    expect(posts).toHaveLength(0)
    const audit = await env.DB.prepare(
      `SELECT source, by_admin FROM audit_logs WHERE action = 'game.update'`,
    ).first<{ source: string; by_admin: number }>()
    expect(audit).toEqual({ source: 'discord', by_admin: 0 })

    // 終了した卓は、候補から外れる
    const again = await run(deps, interaction(GM, 'end-table'))
    expect(contentOf(again)).toBe('このコマンドは、卓のスレッドの中で実行してください')
  })

  it('GMでない人は、終了にできない', async () => {
    const deps = makeDeps(testDiscord().client)
    await setup(deps)
    const response = await run(deps, interaction(MEMBER, 'end-table'))
    expect(contentOf(response)).toBe('このスレッドに、あなたがGMの進行中の卓がありません')
  })
})

describe('table のオートコンプリート', () => {
  it('実行者がGMの卓だけ。スレッドの外では空', async () => {
    const deps = makeDeps(testDiscord().client)
    const { gameId } = await setup(deps)
    const focus = (member: typeof GM, patch: Partial<Interaction> = {}) =>
      interaction(
        member,
        'add',
        {},
        {
          type: 4,
          data: { name: 'add', options: [{ name: 'table', type: 3, value: '卓', focused: true }] },
          ...patch,
        },
      )
    expect((await run(deps, focus(GM))).data?.choices).toEqual([{ name: '卓A', value: gameId }])
    expect((await run(deps, focus(MEMBER))).data?.choices).toEqual([])
    expect((await run(deps, focus(GM, { channel_id: OTHER_THREAD }))).data?.choices).toEqual([])
  })
})

describe('/remove は、そのスレッドの卓だけが対象', () => {
  async function twoThreads(deps: Deps) {
    const gm = await userOf(GM!.user.id)
    const a = await createGame(deps, gm, { name: '卓A', notifyChannelId: THREAD })
    const b = await createGame(deps, gm, { name: '卓B', notifyChannelId: OTHER_THREAD })
    const make = async (gameId: string) =>
      (
        await createSession(deps, gm, gameId, {
          date: day3,
          startTime: '21:00',
          notice: false,
        })
      ).session.id
    return { sessionA: await make(a.id), sessionB: await make(b.id) }
  }

  const focus = (channelId: string | undefined) =>
    interaction(
      GM,
      'remove',
      {},
      {
        type: 4,
        channel_id: channelId,
        data: { name: 'remove', options: [{ name: 'session', type: 3, value: '', focused: true }] },
      },
    )

  it('候補は、実行したスレッドの卓の回だけ。スレッドの外では、空', async () => {
    const deps = makeDeps(testDiscord().client)
    const { sessionA, sessionB } = await twoThreads(deps)
    const here = (await run(deps, focus(THREAD))).data?.choices as { value: string }[]
    expect(here.map((choice) => choice.value)).toEqual([sessionA])
    const there = (await run(deps, focus(OTHER_THREAD))).data?.choices as { value: string }[]
    expect(there.map((choice) => choice.value)).toEqual([sessionB])
    expect((await run(deps, focus('12345'))).data?.choices).toEqual([])
    expect((await run(deps, focus(undefined))).data?.choices).toEqual([])
  })

  it('別のスレッドの回のIDを指定しても、取り消せない(権限があっても)', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    const { sessionA, sessionB } = await twoThreads(deps)
    await run(deps, interaction(GM, 'remove', { session: sessionB }))
    expect(edits[0]).toBe('予定が見つかりませんでした')
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM game_sessions').first<{
      n: number
    }>()
    expect(count?.n).toBe(2)
    await run(deps, interaction(GM, 'remove', { session: sessionA }))
    expect(edits[1]).toContain('### 予定を取り消しました')
  })
})

describe('/table でメンバーを指定する', () => {
  /** `resolved` に、指定した人のロール(資格の判定に使う)が入る */
  function withMembers(
    members: (typeof MOCK_MEMBERS)[number][],
    extra: Record<string, string | number> = {},
  ) {
    const options: Record<string, string> = {}
    members.forEach((member, index) => (options[`member${index + 1}`] = member.user.id))
    const base = interaction(GM, 'table', { name: 'メンバー卓', ...options, ...extra })
    base.data!.resolved = {
      users: Object.fromEntries(members.map((member) => [member.user.id, member.user])),
      members: Object.fromEntries(
        members.map((member) => [member.user.id, { nick: member.nick, roles: member.roles }]),
      ),
    }
    return base
  }

  async function memberIdsOfGame() {
    const { results } = await env.DB.prepare(
      `SELECT u.discord_id FROM game_members m JOIN users u ON u.id = m.user_id ORDER BY u.discord_id`,
    ).all<{ discord_id: string }>()
    return results.map((row) => row.discord_id)
  }

  it('指定した人が、メンバーに入る(作成した人も入る)。Webに行がない人は、作られる', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    await run(deps, withMembers([MEMBER!, ADMIN!]))
    expect(edits[0]).toContain('卓「メンバー卓」を作成しました')
    expect(edits[0]).toContain(`メンバー: <@${MEMBER!.user.id}>,<@${ADMIN!.user.id}>`)
    expect(await memberIdsOfGame()).toEqual(
      [GM!, MEMBER!, ADMIN!].map((member) => member.user.id).sort(),
    )
    expect(await findUserByDiscordId(env.DB, MEMBER!.user.id)).not.toBeNull()
  })

  it('自分や重複を指定しても、1回だけ入る', async () => {
    const { client } = testDiscord()
    const deps = makeDeps(client)
    await run(deps, withMembers([GM!, MEMBER!, MEMBER!]))
    expect(await memberIdsOfGame()).toEqual([GM!, MEMBER!].map((member) => member.user.id).sort())
  })

  it('資格のない人(階級なし・Bot)が含まれていたら、卓は作らず、名前を知らせる', async () => {
    const { client, edits } = testDiscord()
    const deps = makeDeps(client)
    const bot = MOCK_MEMBERS[5]!
    await run(deps, withMembers([MEMBER!, NO_RANK!, bot]))
    expect(edits[0]).toContain('メンバーに入れられない人がいます')
    expect(edits[0]).toContain('階級なしさん')
    expect(edits[0]).toContain('卓は作成していません')
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM games').first<{ n: number }>()
    expect(count?.n).toBe(0)
  })
})
