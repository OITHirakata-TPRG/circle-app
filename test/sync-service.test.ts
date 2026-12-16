import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { listUsers } from '../src/worker/db/users'
import { MOCK_MEMBERS, MOCK_ROLES } from '../src/worker/dev/fixtures'
import { AppError } from '../src/worker/lib/errors'
import { loginWithDiscordId } from '../src/worker/services/auth'
import { GRACE_SECONDS } from '../src/worker/services/sync-plan'
import { manualSync, runDailySync, syncMembers } from '../src/worker/services/sync'
import {
  ADMIN_CHANNEL_ID,
  DAY,
  failingDiscord,
  makeDeps,
  NOW,
  resetDb,
  testConfig,
  testDiscord,
} from './helpers'

beforeEach(resetDb)

const cron = { dryRun: false, actor: null }
const countUsers = async () => (await listUsers(env.DB)).length

describe('syncMembers', () => {
  it('資格のある人(管理者・GM・一般・下位の4人)だけを作る。Botと階級なしは除く', async () => {
    const { client } = testDiscord()
    const result = await syncMembers(makeDeps(client), cron)
    expect(result.counts).toEqual({ created: 4, updated: 0, left: 0, returned: 0 })
    const users = await listUsers(env.DB)
    expect(users.map((user) => user.displayName).sort()).toEqual(
      ['GM太郎', '下位さん', '一般さん', '管理者さん'].sort(),
    )
    expect(users.find((user) => user.displayName === 'GM太郎')).toMatchObject({
      rankLevel: 3,
      term: 24,
    })
  })

  it('2回目は、変更なし', async () => {
    const { client } = testDiscord()
    await syncMembers(makeDeps(client), cron)
    const result = await syncMembers(makeDeps(client), cron)
    expect(result.counts).toEqual({ created: 0, updated: 0, left: 0, returned: 0 })
  })

  it('ドライランは、計画だけを返し、何も書かない(操作ログも)', async () => {
    const { client, posts } = testDiscord()
    const result = await syncMembers(makeDeps(client), { dryRun: true, actor: null })
    expect(result).toMatchObject({ dryRun: true, counts: { created: 4 } })
    expect(await countUsers()).toBe(0)
    const logs = await env.DB.prepare('SELECT COUNT(*) AS n FROM audit_logs').first<{ n: number }>()
    expect(logs?.n).toBe(0)
    expect(posts).toEqual([])
  })

  it('ロールが外れた人は left_at が付き、戻れば復帰する(何も失わない)', async () => {
    await syncMembers(makeDeps(testDiscord().client), cron)
    const without = testDiscord({
      listMembers: async () => MOCK_MEMBERS.filter((m) => m.user.username !== 'member'),
    })
    const left = await syncMembers(makeDeps(without.client), cron)
    expect(left).toMatchObject({ counts: { left: 1 }, left: ['一般さん'] })

    const back = await syncMembers(makeDeps(testDiscord().client), cron)
    expect(back).toMatchObject({ counts: { returned: 1 }, returned: ['一般さん'] })
    expect((await listUsers(env.DB)).every((user) => user.leftAt === null)).toBe(true)
  })

  it('表示名・階級の変更を、更新として反映する', async () => {
    await syncMembers(makeDeps(testDiscord().client), cron)
    const renamed = testDiscord({
      listMembers: async () =>
        MOCK_MEMBERS.map((m) => (m.user.username === 'member' ? { ...m, nick: '改名後' } : m)),
    })
    const result = await syncMembers(makeDeps(renamed.client), cron)
    expect(result.counts.updated).toBe(1)
    expect((await listUsers(env.DB)).map((u) => u.displayName)).toContain('改名後')
  })

  it('資格を失う人が5人以上なら、管理用チャンネルに、名前と削除予定日を通知する(メンションなし)', async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({
      user: { id: `70000000000000000${i}`, username: `u${i}`, global_name: null, avatar: null },
      nick: `メンバー${i}`,
      roles: [MOCK_MEMBERS[2]!.roles[0]!],
    }))
    const full = testDiscord({ listMembers: async () => many })
    await syncMembers(makeDeps(full.client), cron)
    expect(await countUsers()).toBe(5)

    const empty = testDiscord({ listMembers: async () => [] })
    await syncMembers(makeDeps(empty.client), cron)
    expect(empty.posts).toHaveLength(1)
    expect(empty.posts[0]!.channelId).toBe(ADMIN_CHANNEL_ID)
    expect(empty.posts[0]!.content).toContain('5人')
    expect(empty.posts[0]!.content).toContain('メンバー0')
    // 5人未満なら、通知しない(上の同期では、通知は出ていない)
    expect(full.posts).toEqual([])
  })

  it('取得に失敗したら、何も変更せず、管理用チャンネルに通知する', async () => {
    await syncMembers(makeDeps(testDiscord().client), cron)
    const failing = failingDiscord('discord_429')
    await expect(syncMembers(makeDeps(failing.client), cron)).rejects.toMatchObject({ status: 502 })
    expect(await countUsers()).toBe(4)
    expect(failing.posts).toHaveLength(1)
    expect(failing.posts[0]!.content).toContain('失敗')
    const last = await env.DB.prepare(
      `SELECT detail FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    ).first<{ detail: string }>()
    expect(JSON.parse(last!.detail)).toEqual({ ok: false, error: 'discord_429' })
  })

  it('メンバー一覧が取れても、ロール一覧が失敗したら、何も変更しない', async () => {
    const partial = testDiscord({
      listRoles: async () => {
        throw new Error('boom')
      },
    })
    await expect(syncMembers(makeDeps(partial.client), cron)).rejects.toBeInstanceOf(AppError)
    expect(await countUsers()).toBe(0)
  })

  it('期のロールの表記が、1件も一致しないときは、期の更新を飛ばす(全員の期が消える事故の防止)', async () => {
    await syncMembers(makeDeps(testDiscord().client), cron)
    const noTermRoles = testDiscord({
      listRoles: async () => MOCK_ROLES.filter((r) => !r.name.endsWith('期')),
    })
    const result = await syncMembers(makeDeps(noTermRoles.client), cron)
    expect(result.termSkipped).toBe(true)
    expect((await listUsers(env.DB)).find((u) => u.displayName === 'GM太郎')?.term).toBe(24)
    expect(noTermRoles.posts[0]?.content).toContain('期のロール')
  })

  it('管理用チャンネルが未設定でも、同期は成功する', async () => {
    const result = await syncMembers(
      makeDeps(testDiscord().client, { config: testConfig({ adminChannelId: undefined }) }),
      cron,
    )
    expect(result.counts.created).toBe(4)
  })
})

describe('manualSync', () => {
  const actor = { id: 'admin-user', name: '管理者さん' }

  it('ドライラン以外は、前回から1分以内ならクールダウン(429)。ドライランは対象外', async () => {
    const { client } = testDiscord()
    await manualSync(makeDeps(client), actor, false)
    await expect(
      manualSync(makeDeps(client, { now: NOW + 30 }), actor, false),
    ).rejects.toMatchObject({
      status: 429,
      code: 'cooldown',
      headers: { 'Retry-After': '30' },
    })
    await expect(
      manualSync(makeDeps(client, { now: NOW + 30 }), actor, true),
    ).resolves.toMatchObject({ dryRun: true })
    await expect(
      manualSync(makeDeps(client, { now: NOW + 60 }), actor, false),
    ).resolves.toBeDefined()
  })

  it('Cronの同期は、クールダウンの対象にしない', async () => {
    const { client } = testDiscord()
    await syncMembers(makeDeps(client), cron)
    await expect(manualSync(makeDeps(client), actor, false)).resolves.toBeDefined()
  })

  it('手動同期では、削除しない', async () => {
    const { client } = testDiscord()
    await syncMembers(makeDeps(client), cron)
    await env.DB.prepare('UPDATE users SET left_at = ?1 WHERE discord_id = ?2')
      .bind(NOW - GRACE_SECONDS - DAY, MOCK_MEMBERS[3]!.user.id)
      .run()
    const gone = testDiscord({
      listMembers: async () => MOCK_MEMBERS.filter((m) => m.user.username !== 'junior'),
    })
    await manualSync(makeDeps(gone.client), actor, false)
    expect(await countUsers()).toBe(4)
  })
})

describe('runDailySync', () => {
  const expireOne = () =>
    env.DB.prepare('UPDATE users SET left_at = ?1 WHERE discord_id = ?2')
      .bind(NOW - GRACE_SECONDS, MOCK_MEMBERS[3]!.user.id)
      .run()

  it('同期が成功したら、猶予(3日)切れのユーザーを削除し、その件数を操作ログに残す', async () => {
    await syncMembers(makeDeps(testDiscord().client), cron)
    await expireOne()
    const gone = testDiscord({
      listMembers: async () => MOCK_MEMBERS.filter((m) => m.user.username !== 'junior'),
    })
    expect(await runDailySync(makeDeps(gone.client))).toEqual({ synced: true, purged: true })
    expect(await countUsers()).toBe(3)
    const purge = await env.DB.prepare(
      `SELECT detail FROM audit_logs WHERE action = 'members.purge'`,
    ).first<{ detail: string }>()
    expect(JSON.parse(purge!.detail)).toMatchObject({ users: 1 })
  })

  it('メンバーでなくなった人のダイス設定だけを削除する(メンバーなら、資格がなくても残す)', async () => {
    const insert = (id: string) =>
      env.DB.prepare(
        `INSERT INTO dice_user_settings (discord_id, game_system, updated_at) VALUES (?1, 'DiceBot', 1)`,
      )
        .bind(id)
        .run()
    await insert(MOCK_MEMBERS[2]!.user.id) // メンバー
    await insert(MOCK_MEMBERS[4]!.user.id) // メンバーだが、階級なし
    await insert('999000000000000001') // サーバーにいない
    await runDailySync(makeDeps(testDiscord().client))
    const rows = await env.DB.prepare('SELECT discord_id FROM dice_user_settings').all<{
      discord_id: string
    }>()
    expect(rows.results.map((row) => row.discord_id).sort()).toEqual(
      [MOCK_MEMBERS[2]!.user.id, MOCK_MEMBERS[4]!.user.id].sort(),
    )
    const purge = await env.DB.prepare(
      `SELECT detail FROM audit_logs WHERE action = 'members.purge'`,
    ).first<{ detail: string }>()
    expect(JSON.parse(purge!.detail)).toMatchObject({ diceSettings: 1 })
  })

  it('同期が失敗した日は、ダイス設定も削除しない', async () => {
    await env.DB.prepare(
      `INSERT INTO dice_user_settings (discord_id, game_system, updated_at) VALUES ('999000000000000001', 'DiceBot', 1)`,
    ).run()
    await runDailySync(makeDeps(failingDiscord().client))
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM dice_user_settings').first<{
      n: number
    }>()
    expect(row?.n).toBe(1)
  })

  it('同期が失敗した日は、削除もしない', async () => {
    await syncMembers(makeDeps(testDiscord().client), cron)
    await expireOne()
    expect(await runDailySync(makeDeps(failingDiscord().client))).toEqual({
      synced: false,
      purged: false,
    })
    expect(await countUsers()).toBe(4)
  })

  it('猶予の途中で資格が戻れば、何も失わず復帰する', async () => {
    await syncMembers(makeDeps(testDiscord().client), cron)
    await env.DB.prepare('UPDATE users SET left_at = ?1')
      .bind(NOW - 2 * DAY)
      .run()
    await runDailySync(makeDeps(testDiscord().client))
    const users = await listUsers(env.DB)
    expect(users).toHaveLength(4)
    expect(users.every((user) => user.leftAt === null)).toBe(true)
  })
})

describe('ログインと同期の組み合わせ', () => {
  it('同期で資格を失った人は、既存のセッションが無効になる', async () => {
    const deps = makeDeps(testDiscord().client)
    const { token } = await loginWithDiscordId(deps, MOCK_MEMBERS[2]!.user.id, undefined)
    const without = testDiscord({
      listMembers: async () => MOCK_MEMBERS.filter((m) => m.user.username !== 'member'),
    })
    await syncMembers(makeDeps(without.client), cron)
    const sessions = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_sessions').first<{
      n: number
    }>()
    expect(sessions?.n).toBe(0)
    expect(token).toBeTruthy()
  })
})
