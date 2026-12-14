import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  MOCK_ADMIN_ROLE_ID,
  MOCK_GUILD_ID,
  MOCK_MEMBERS,
  MOCK_RANK_ROLE_IDS,
  MOCK_TERM_ROLE_IDS,
} from '../src/worker/dev/fixtures'
import { DiscordError } from '../src/worker/discord/types'
import { handleInteraction } from '../src/worker/interactions/handle'
import type { Interaction } from '../src/worker/interactions/types'
import { isAssignableRole } from '../src/worker/services/role-panel'
import { makeDeps, resetDb, testConfig, testDiscord, testRoles } from './helpers'

const MEMBER = MOCK_MEMBERS[2]!
const PANEL = 'panel-1'
const GAME_ROLE = '920000000000000001'

beforeEach(async () => {
  await resetDb()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM role_panels'),
    env.DB.prepare(
      `INSERT INTO role_panels (id, channel_id, content, created_at, updated_at) VALUES (?1, '1', '本文', 0, 0)`,
    ).bind(PANEL),
    ...[
      [GAME_ROLE, 0],
      [MOCK_ADMIN_ROLE_ID, 1],
      [MOCK_RANK_ROLE_IDS[4], 2],
      [MOCK_RANK_ROLE_IDS[1], 3],
      [MOCK_TERM_ROLE_IDS[25], 4],
    ].map(([role, position]) =>
      env.DB.prepare(
        `INSERT INTO role_panel_items (panel_id, role_id, label, position) VALUES (?1, ?2, 'x', ?3)`,
      ).bind(PANEL, role, position),
    ),
  ])
})

function press(customId: string, roles: string[] = MEMBER.roles, patch: Partial<Interaction> = {}) {
  const interaction: Interaction = {
    id: '1',
    type: 3,
    application_id: '10',
    token: 'tok',
    guild_id: MOCK_GUILD_ID,
    channel_id: '1',
    member: { user: MEMBER.user, nick: null, roles },
    data: { custom_id: customId },
    ...patch,
  }
  return interaction
}

async function run(interaction: Interaction, fail?: DiscordError) {
  const { client: roles, calls } = testRoles(fail)
  const deps = { ...makeDeps(testDiscord().client), roles }
  const response = await handleInteraction({
    deps,
    bot: 'roles',
    interaction,
    origin: 'https://example.test',
    defer: () => {},
  })
  return { content: String(response.data?.content ?? ''), flags: response.data?.flags, calls }
}

describe('ロールの対象', () => {
  it('管理者ロールと、上位の階級ロールは対象外。下位2つの階級ロールと、期のロール、その他は対象', () => {
    const config = testConfig()
    expect(isAssignableRole(config, MOCK_ADMIN_ROLE_ID)).toBe(false)
    expect(isAssignableRole(config, MOCK_RANK_ROLE_IDS[4])).toBe(false)
    expect(isAssignableRole(config, MOCK_RANK_ROLE_IDS[3])).toBe(false)
    expect(isAssignableRole(config, MOCK_RANK_ROLE_IDS[2])).toBe(true)
    expect(isAssignableRole(config, MOCK_RANK_ROLE_IDS[1])).toBe(true)
    expect(isAssignableRole(config, MOCK_TERM_ROLE_IDS[24])).toBe(true)
    expect(isAssignableRole(config, GAME_ROLE)).toBe(true)
  })
})

describe('ロール付与パネルのボタン', () => {
  it('持っていなければ付与し、持っていれば解除する(本人にだけ。ロールのメンションは飛ばない)', async () => {
    const added = await run(press(`rp:${PANEL}:0`))
    expect(added.content).toBe(`<@&${GAME_ROLE}> を付与しました`)
    expect(added.flags).toBe(64)
    expect(added.calls).toEqual([
      { op: 'add', userId: MEMBER.user.id, roleId: GAME_ROLE, reason: 'ロール付与パネル' },
    ])

    const removed = await run(press(`rp:${PANEL}:0`, [...MEMBER.roles, GAME_ROLE]))
    expect(removed.content).toBe(`<@&${GAME_ROLE}> を解除しました`)
    expect(removed.calls[0]?.op).toBe('remove')
  })

  it('下位の階級ロールと、期のロールも、同じように扱う', async () => {
    expect((await run(press(`rp:${PANEL}:3`))).content).toContain('を付与しました')
    expect((await run(press(`rp:${PANEL}:4`))).content).toContain('を付与しました')
  })

  it('管理者ロール・上位の階級のボタンは、押された時点でも断る(Discordを呼ばない)', async () => {
    for (const position of [1, 2]) {
      const result = await run(press(`rp:${PANEL}:${position}`))
      expect(result.content).toBe('このロールは付与できません')
      expect(result.calls).toEqual([])
    }
  })

  it('パネルや項目がない、形式が違うボタンは、無効', async () => {
    for (const id of [`rp:${PANEL}:9`, 'rp:nope:0', 'rp:x', 'other:1:0', '']) {
      const result = await run(press(id))
      expect(result.content).toBe('このボタンは無効です')
      expect(result.calls).toEqual([])
    }
  })

  it('Discordの失敗(権限・ロール階層など)は、管理者への連絡を促す', async () => {
    const result = await run(press(`rp:${PANEL}:0`), new DiscordError('discord_403'))
    expect(result.content).toBe('ロールを変更できませんでした。管理者に連絡してください')
  })

  it('対象のサーバーでなければ、拒否する', async () => {
    const result = await run(press(`rp:${PANEL}:0`, MEMBER.roles, { guild_id: '1' }))
    expect(result.content).toBe('このサーバーでは使えません')
    expect(result.calls).toEqual([])
  })
})
