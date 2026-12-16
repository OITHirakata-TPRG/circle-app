import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { insertAuditLog, findLastManualSyncAt } from '../src/worker/db/audit'
import { purgeExpired } from '../src/worker/db/purge'
import {
  findUserByDiscordId,
  findUserBySession,
  listUsers,
  markUserLeft,
  writeLogin,
  writeSync,
} from '../src/worker/db/users'

const db = env.DB
const NOW = 1_800_000_000
const DAY = 86_400

const member = (discordId: string, patch = {}) => ({
  discordId,
  displayName: `name-${discordId}`,
  avatar: null,
  rankLevel: 2,
  term: 24,
  isAdmin: false,
  ...patch,
})

async function login(
  discordId: string,
  sessionId: string,
  patch = {},
  oldSessionId: string | null = null,
) {
  return writeLogin(db, {
    userId: `user-${discordId}`,
    identityId: `identity-${discordId}-${sessionId}`,
    member: member(discordId, patch),
    sessionId,
    oldSessionId,
    now: NOW,
    expiresAt: NOW + 30 * DAY,
  })
}

beforeEach(async () => {
  // 外部キーのCASCADEで、子の行も消える
  await db.batch([db.prepare('DELETE FROM users'), db.prepare('DELETE FROM audit_logs')])
})

describe('ログイン(writeLogin)', () => {
  it('ユーザー・ログイン手段・セッションを作り、セッションからユーザーを引ける', async () => {
    const userId = await login('1', 's1')
    expect(userId).toBe('user-1')
    expect(await findUserBySession(db, 's1', NOW)).toMatchObject({ id: 'user-1', rankLevel: 2 })
    const identity = await db.prepare('SELECT provider, provider_key FROM auth_identities').first()
    expect(identity).toEqual({ provider: 'discord', provider_key: '1' })
  })

  it('2回目のログインは、同じユーザーを更新し、古いセッションを削除する', async () => {
    await login('1', 's1')
    const userId = await login('1', 's2', { displayName: '改名', rankLevel: 3 }, 's1')
    expect(userId).toBe('user-1')
    expect(await findUserBySession(db, 's1', NOW)).toBeNull()
    expect(await findUserBySession(db, 's2', NOW)).toMatchObject({
      displayName: '改名',
      rankLevel: 3,
    })
    const count = await db
      .prepare('SELECT COUNT(*) AS n FROM auth_identities')
      .first<{ n: number }>()
    expect(count?.n).toBe(1)
  })

  it('複数の端末で、同時にログインできる', async () => {
    await login('1', 's1')
    await login('1', 's2')
    expect(await findUserBySession(db, 's1', NOW)).not.toBeNull()
    expect(await findUserBySession(db, 's2', NOW)).not.toBeNull()
  })

  it('期限切れのセッション、left_at のあるユーザーは、検証に通らない', async () => {
    await login('1', 's1')
    expect(await findUserBySession(db, 's1', NOW + 30 * DAY)).toBeNull()
    await markUserLeft(db, 'user-1', NOW)
    expect(await findUserBySession(db, 's1', NOW)).toBeNull()
    expect((await findUserByDiscordId(db, '1'))?.leftAt).toBe(NOW)
  })

  it('left_at のあるユーザーが、資格を満たしてログインすると、復帰する', async () => {
    await login('1', 's1')
    await markUserLeft(db, 'user-1', NOW)
    await login('1', 's2')
    expect((await findUserByDiscordId(db, '1'))?.leftAt).toBeNull()
  })
})

describe('制約(docs/03-data.md)', () => {
  it('階級なしは、管理者のみ許可する', async () => {
    await expect(login('1', 's1', { rankLevel: null, isAdmin: false })).rejects.toThrow()
    await expect(login('2', 's2', { rankLevel: null, isAdmin: true })).resolves.toBe('user-2')
  })
})

describe('同期の書き込み(writeSync)', () => {
  it('新規・更新・復帰・資格喪失を、1回で反映する', async () => {
    await login('1', 's1') // 更新される
    await login('2', 's2') // 資格を失う
    await login('3', 's3')
    await markUserLeft(db, 'user-3', NOW - 100) // 復帰する

    await writeSync(db, {
      created: [{ ...member('4'), id: 'user-4', identityId: 'identity-4' }],
      changed: [
        { ...member('1', { displayName: '改名', isAdmin: true }), id: 'user-1', clearLeft: false },
        { ...member('3'), id: 'user-3', clearLeft: true },
      ],
      leftIds: ['user-2'],
      now: NOW,
    })

    const users = Object.fromEntries((await listUsers(db)).map((user) => [user.discordId, user]))
    expect(users['4']).toMatchObject({ id: 'user-4', rankLevel: 2 })
    expect(users['1']).toMatchObject({ displayName: '改名', isAdmin: true, leftAt: null })
    expect(users['3']?.leftAt).toBeNull()
    expect(users['2']?.leftAt).toBe(NOW)
    // 資格を失った人のセッションは、削除される
    expect(await findUserBySession(db, 's2', NOW)).toBeNull()
    expect(await findUserBySession(db, 's1', NOW)).not.toBeNull()
    const identities = await db
      .prepare('SELECT COUNT(*) AS n FROM auth_identities')
      .first<{ n: number }>()
    expect(identities?.n).toBe(4)
  })

  it('何も変更がなければ、何も書かない', async () => {
    await expect(
      writeSync(db, { created: [], changed: [], leftIds: [], now: NOW }),
    ).resolves.toBeUndefined()
  })
})

describe('削除(purgeExpired)', () => {
  it('猶予(3日)切れのユーザーだけを削除し、子の行も消える', async () => {
    await login('1', 's1')
    await login('2', 's2')
    await login('3', 's3')
    await markUserLeft(db, 'user-1', NOW - 3 * DAY) // 猶予切れ
    await markUserLeft(db, 'user-2', NOW - 3 * DAY + 1) // 猶予内
    const counts = await purgeExpired(db, NOW, '2026-01-01')
    expect(counts.users).toBe(1)
    const ids = (await listUsers(db)).map((user) => user.id).sort()
    expect(ids).toEqual(['user-2', 'user-3'])
    const identities = await db
      .prepare('SELECT COUNT(*) AS n FROM auth_identities')
      .first<{ n: number }>()
    expect(identities?.n).toBe(2)
  })

  it('期限切れのセッションと、90日より古い操作ログを削除する', async () => {
    await login('1', 's1')
    const entry = {
      actorId: 'system',
      actorName: 'システム',
      action: 'members.sync',
      targetType: 'system',
      targetId: 'sync',
      detail: null,
      byAdmin: false,
      source: 'cron' as const,
    }
    await insertAuditLog(db, { ...entry, id: 'old', createdAt: NOW - 90 * DAY })
    await insertAuditLog(db, { ...entry, id: 'new', createdAt: NOW - 90 * DAY + 1 })
    const counts = await purgeExpired(db, NOW + 31 * DAY, '2026-01-01')
    expect(counts.sessions).toBe(1)
    expect(counts.auditLogs).toBe(2) // NOW+31日の時点では、どちらも90日より古い
    const none = await purgeExpired(db, NOW, '2026-01-01')
    expect(none).toEqual({
      users: 0,
      schedules: 0,
      games: 0,
      auditLogs: 0,
      sessions: 0,
      diceSettings: 0,
    })
  })
})

describe('操作ログ', () => {
  it('手動同期の最終時刻を引ける(Cronの実行は、含めない)', async () => {
    const base = {
      actorId: 'user-1',
      actorName: 'a',
      action: 'members.sync',
      targetType: 'system',
      targetId: 'sync',
      detail: null,
      byAdmin: true,
    }
    expect(await findLastManualSyncAt(db)).toBeNull()
    await insertAuditLog(db, { ...base, id: '1', source: 'web', createdAt: 100 })
    await insertAuditLog(db, { ...base, id: '2', source: 'cron', createdAt: 200 })
    expect(await findLastManualSyncAt(db)).toBe(100)
  })
})
