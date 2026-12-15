import { beforeEach, describe, expect, it } from 'vitest'
import type { RolePanelInput } from '../src/shared/types'
import { DiscordError } from '../src/worker/discord/types'
import {
  MOCK_ADMIN_ROLE_ID,
  MOCK_MEMBERS,
  MOCK_RANK_ROLE_IDS,
  MOCK_TERM_ROLE_IDS,
} from '../src/worker/dev/fixtures'
import { AppError } from '../src/worker/lib/errors'
import {
  createPanel,
  editPanel,
  getPanel,
  getPanels,
  listAssignableRoles,
  removePanel,
  sendPanel,
} from '../src/worker/services/role-panel'
import { loginWithDiscordId } from '../src/worker/services/auth'
import { env } from 'cloudflare:workers'
import { createDeps } from '../src/worker/services/deps'
import { listAuditLogs } from '../src/worker/db/admin'
import { makeDeps, resetDb, testConfig, testDiscord, testEnv, testRoles } from './helpers'

beforeEach(resetDb)

const admin = { id: 'admin-1', displayName: '管理者さん' }
const CHANNEL = '970000000000000001'
const item = (roleId: string, label: string | null = 'ラベル') => ({
  roleId,
  label,
  emojiName: null,
  emojiId: null,
  emojiAnimated: false,
})
const input = (patch: Partial<RolePanelInput> = {}): RolePanelInput => ({
  channelId: CHANNEL,
  content: 'ロールを選んでください',
  items: [item(MOCK_TERM_ROLE_IDS[24]), item(MOCK_RANK_ROLE_IDS[1], 'ラベル2')],
  ...patch,
})

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
  return null
}

function setup(rolesFail?: DiscordError) {
  const roles = testRoles(rolesFail)
  const deps = makeDeps(testDiscord().client, {
    roles: roles.client,
    config: testConfig({ appIdRoles: undefined }),
  })
  return { deps, roles }
}

describe('パネルで選べるロール', () => {
  it('管理者ロール・上位の階級ロールは出ない。下位2つの階級と期のロールは出る', async () => {
    const { deps } = setup()
    const ids = (await listAssignableRoles(deps)).map((role) => role.id)
    expect(ids).not.toContain(MOCK_ADMIN_ROLE_ID)
    expect(ids).not.toContain(MOCK_RANK_ROLE_IDS[4])
    expect(ids).not.toContain(MOCK_RANK_ROLE_IDS[3])
    expect(ids).toContain(MOCK_RANK_ROLE_IDS[2])
    expect(ids).toContain(MOCK_RANK_ROLE_IDS[1])
    expect(ids).toContain(MOCK_TERM_ROLE_IDS[24])
  })

  it('@everyone と、連携が管理するロールは出ない。Botのロール以上も出ない', async () => {
    const base = testDiscord().client
    const discord = {
      ...base,
      listRoles: async () => [
        { id: 'r-everyone', name: '@everyone', color: 0, position: 0, managed: false },
        { id: 'r-managed', name: '連携', color: 0, position: 1, managed: true },
        { id: 'r-low', name: '低い', color: 0, position: 2, managed: false },
        { id: 'r-bot', name: 'ロールBot', color: 0, position: 5, managed: true },
        { id: 'r-high', name: '高い', color: 0, position: 6, managed: false },
      ],
      getMember: async () => ({ user: { id: 'bot', username: 'bot' }, roles: ['r-bot'] }),
    }
    const deps = makeDeps(discord, {
      config: testConfig({ guildId: 'r-everyone', appIdRoles: 'bot' }),
    })
    expect((await listAssignableRoles(deps)).map((role) => role.id)).toEqual(['r-low'])
  })
})

describe('作成・編集', () => {
  it('作成すると、ボタンが順番に保存され、操作ログに残る', async () => {
    const { deps } = setup()
    const panel = await createPanel(deps, admin, input())
    expect(panel.messageId).toBeNull()
    expect(panel.items.map((row) => row.roleId)).toEqual([
      MOCK_TERM_ROLE_IDS[24],
      MOCK_RANK_ROLE_IDS[1],
    ])
    expect((await getPanels(deps)).items).toEqual([
      expect.objectContaining({ id: panel.id, itemCount: 2, messageId: null }),
    ])
    const logs = await listAuditLogs(env.DB, {
      limit: 10,
      before: null,
      actorId: null,
      action: 'rolepanel.create',
      from: null,
      to: null,
    })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ targetType: 'role_panel', targetId: panel.id, byAdmin: true })
  })

  it('使えないロール(管理者・上位の階級・存在しないロール)は、role_not_allowed', async () => {
    const { deps } = setup()
    for (const roleId of [MOCK_ADMIN_ROLE_ID, MOCK_RANK_ROLE_IDS[4], '123456']) {
      expect(await codeOf(createPanel(deps, admin, input({ items: [item(roleId)] })))).toBe(
        'role_not_allowed',
      )
    }
    expect((await getPanels(deps)).items).toEqual([])
  })

  it('入力の検証: 文字も絵文字もない、80文字超、同じロールの重複、26個以上', async () => {
    const { deps } = setup()
    const bad = [
      [item(MOCK_TERM_ROLE_IDS[24], null)],
      [item(MOCK_TERM_ROLE_IDS[24], 'あ'.repeat(81))],
      [item(MOCK_TERM_ROLE_IDS[24]), item(MOCK_TERM_ROLE_IDS[24], '別')],
      Array.from({ length: 26 }, () => item(MOCK_TERM_ROLE_IDS[24])),
    ]
    for (const items of bad) {
      expect(await codeOf(createPanel(deps, admin, input({ items })))).toBe('validation_error')
    }
    // 絵文字だけのボタンは、よい。80文字ちょうども、よい
    const ok = await createPanel(
      deps,
      admin,
      input({
        items: [
          { ...item(MOCK_TERM_ROLE_IDS[24], null), emojiName: '🎲' },
          item(MOCK_TERM_ROLE_IDS[25], 'あ'.repeat(80)),
        ],
      }),
    )
    expect(ok.items).toHaveLength(2)
  })

  it('編集: ボタンを入れ替える。チャンネルを変えると、送信済みの印が外れる', async () => {
    const { deps } = setup()
    const panel = await createPanel(deps, admin, input())
    await sendPanel(deps, admin, panel.id)
    const same = await editPanel(
      deps,
      admin,
      panel.id,
      input({ content: '更新', items: [item(MOCK_TERM_ROLE_IDS[25])] }),
    )
    expect(same.content).toBe('更新')
    expect(same.items.map((row) => row.roleId)).toEqual([MOCK_TERM_ROLE_IDS[25]])
    expect(same.messageId).toBe('msg-1')

    const moved = await editPanel(deps, admin, panel.id, input({ channelId: '970000000000000002' }))
    expect(moved.messageId).toBeNull()
    expect(await codeOf(editPanel(deps, admin, 'nothing', input()))).toBe('not_found')
  })
})

describe('送信・削除', () => {
  it('未送信なら投稿してIDを保存し、送信済みなら編集する。ボタンは5個ずつの行', async () => {
    const { deps, roles } = setup()
    const items = [item(MOCK_TERM_ROLE_IDS[24], 'b0'), item(MOCK_TERM_ROLE_IDS[25], 'b1')]
    const panel = await createPanel(deps, admin, input({ items }))
    const sent = await sendPanel(deps, admin, panel.id)
    expect(sent.messageId).toBe('msg-1')
    expect(roles.panels[0]).toMatchObject({ op: 'post', channelId: CHANNEL })
    const message = roles.panels[0]!.message!
    expect(message.content).toBe('ロールを選んでください')
    expect(message.components).toEqual([
      {
        type: 1,
        components: [
          { type: 2, style: 2, custom_id: `rp:${panel.id}:0`, label: 'b0' },
          { type: 2, style: 2, custom_id: `rp:${panel.id}:1`, label: 'b1' },
        ],
      },
    ])

    await sendPanel(deps, admin, panel.id)
    expect(roles.panels[1]).toMatchObject({ op: 'edit', messageId: 'msg-1' })
    expect((await getPanel(deps, panel.id)).messageId).toBe('msg-1')
  })

  it('25個は、5行に分かれ、カスタム絵文字は id つきで送る', async () => {
    const { deps, roles } = setup()
    const roleIds = [
      MOCK_TERM_ROLE_IDS[24],
      MOCK_TERM_ROLE_IDS[25],
      MOCK_RANK_ROLE_IDS[1],
      MOCK_RANK_ROLE_IDS[2],
    ]
    // 同じロールは使えないので、25個は、DBに直接入れる
    const panel = await createPanel(deps, admin, input({ items: [item(roleIds[0]!)] }))
    await env.DB.batch(
      Array.from({ length: 24 }, (_, index) =>
        env.DB.prepare(
          `INSERT INTO role_panel_items (panel_id, role_id, label, emoji_name, emoji_id, emoji_animated, position)
           VALUES (?1, ?2, 'x', 'e', '55', 1, ?3)`,
        ).bind(panel.id, `9${index}`, index + 1),
      ),
    )
    await sendPanel(deps, admin, panel.id)
    const rows = roles.panels[0]!.message!.components as { components: { emoji?: unknown }[] }[]
    expect(rows.map((row) => row.components.length)).toEqual([5, 5, 5, 5, 5])
    expect(rows[0]!.components[1]!.emoji).toEqual({ id: '55', name: 'e', animated: true })
  })

  it('Discordの失敗は、理由コードつきの discord_error。保存は変わらない', async () => {
    const { deps } = setup(new DiscordError('discord_403'))
    const panel = await createPanel(deps, admin, input())
    try {
      await sendPanel(deps, admin, panel.id)
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect(error).toMatchObject({ status: 502, code: 'discord_error', reason: 'discord_403' })
    }
    expect((await getPanel(deps, panel.id)).messageId).toBeNull()
  })

  it('削除: 既定でDiscordのメッセージも削除。失敗しても、DBの行は消え、結果を返す', async () => {
    const { deps, roles } = setup()
    const panel = await createPanel(deps, admin, input())
    await sendPanel(deps, admin, panel.id)
    expect(await removePanel(deps, admin, panel.id, true)).toEqual({ messageDeleted: true })
    expect(roles.panels.at(-1)).toMatchObject({ op: 'delete', messageId: 'msg-1' })
    expect(await codeOf(getPanel(deps, panel.id))).toBe('not_found')
    const items = await env.DB.prepare('SELECT COUNT(*) AS n FROM role_panel_items').first<{
      n: number
    }>()
    expect(items!.n).toBe(0)

    const failing = setup(new DiscordError('discord_5xx'))
    const second = await createPanel(failing.deps, admin, input())
    await env.DB.prepare('UPDATE role_panels SET message_id = ?2 WHERE id = ?1')
      .bind(second.id, 'm')
      .run()
    expect(await removePanel(failing.deps, admin, second.id, true)).toEqual({
      messageDeleted: false,
    })
    expect(await codeOf(getPanel(failing.deps, second.id))).toBe('not_found')

    // メッセージを残す指定
    const third = await createPanel(deps, admin, input())
    await sendPanel(deps, admin, third.id)
    const before = roles.panels.length
    expect(await removePanel(deps, admin, third.id, false)).toEqual({ messageDeleted: null })
    expect(roles.panels.length).toBe(before)
  })
})

describe('/api/circle/role-panels', () => {
  async function api() {
    const { default: app } = await import('../src/worker/app')
    const environment = testEnv()
    const cookieFor = async (discordId: string) => {
      const deps = await createDeps(environment)
      const { token } = await loginWithDiscordId(deps, discordId, undefined)
      return `__Host-session=${token}`
    }
    const call = (cookie: string, path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers)
      headers.set('Cookie', cookie)
      if (init.method && init.method !== 'GET') headers.set('Origin', 'http://localhost')
      if (init.body) headers.set('Content-Type', 'application/json')
      return app.request(`http://localhost${path}`, { ...init, headers }, environment)
    }
    return { call, cookieFor }
  }

  it('一般のメンバーには404', async () => {
    const { call, cookieFor } = await api()
    const member = await cookieFor(MOCK_MEMBERS[2]!.user.id)
    expect((await call(member, '/api/circle/role-panels')).status).toBe(404)
  })

  it('DISABLE_BOT_ROLES=1 なら、管理者でも、パネルとDiscordの一覧のAPIは404。/api/me は、無効と伝える', async () => {
    const environment = testEnv({ DISABLE_BOT_ROLES: '1' })
    const { default: app } = await import('../src/worker/app')
    const deps = await createDeps(environment)
    const { token } = await loginWithDiscordId(deps, MOCK_MEMBERS[0]!.user.id, undefined)
    const call = (path: string) =>
      app.request(
        `http://localhost${path}`,
        { headers: { Cookie: `__Host-session=${token}` } },
        environment,
      )
    for (const path of [
      '/api/circle/role-panels',
      '/api/circle/role-panels/x',
      '/api/circle/discord/roles',
      '/api/circle/discord/emojis',
      '/api/circle/discord/channels',
    ]) {
      expect((await call(path)).status).toBe(404)
    }
    expect((await call('/api/circle/status')).status).toBe(200)
    const me = (await (await call('/api/me')).json()) as { config: { rolesBotEnabled: boolean } }
    expect(me.config.rolesBotEnabled).toBe(false)
  })

  it('管理者は、作成・取得・削除ができる。使えないロールや、余計な項目は、400', async () => {
    const { call, cookieFor } = await api()
    const cookie = await cookieFor(MOCK_MEMBERS[0]!.user.id)
    const created = await call(cookie, '/api/circle/role-panels', {
      method: 'POST',
      body: JSON.stringify(input()),
    })
    expect(created.status).toBe(201)
    const panel = (await created.json()) as { id: string }
    const bad = await call(cookie, '/api/circle/role-panels', {
      method: 'POST',
      body: JSON.stringify(input({ items: [item(MOCK_ADMIN_ROLE_ID)] })),
    })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ error: { code: 'role_not_allowed' } })
    const invalid = await call(cookie, '/api/circle/role-panels', {
      method: 'POST',
      body: JSON.stringify({ ...input(), extra: 1 }),
    })
    expect(invalid.status).toBe(400)

    const del = await call(cookie, `/api/circle/role-panels/${panel.id}`, { method: 'DELETE' })
    expect(del.status).toBe(200)
    expect((await call(cookie, `/api/circle/role-panels/${panel.id}`)).status).toBe(404)
  })

  it('ロール・絵文字・チャンネルの一覧', async () => {
    const { call, cookieFor } = await api()
    const cookie = await cookieFor(MOCK_MEMBERS[0]!.user.id)
    const roles = (await (await call(cookie, '/api/circle/discord/roles')).json()) as {
      items: { id: string }[]
    }
    expect(roles.items.map((role) => role.id)).toContain(MOCK_TERM_ROLE_IDS[24])
    expect((await call(cookie, '/api/circle/discord/emojis')).status).toBe(200)
    expect((await call(cookie, '/api/circle/discord/channels')).status).toBe(200)
  })
})
