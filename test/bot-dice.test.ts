import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { MOCK_GUILD_ID, MOCK_MEMBERS } from '../src/worker/dev/fixtures'
import { handleInteraction } from '../src/worker/interactions/handle'
import { DICE_COMMANDS } from '../src/worker/interactions/dice/commands'
import { DICE_SYSTEMS, systemOf } from '../src/worker/interactions/dice/systems'
import type { Interaction, InteractionResponse } from '../src/worker/interactions/types'
import { makeDeps, resetDb, testDiscord } from './helpers'

const MEMBER = MOCK_MEMBERS[2]!

beforeEach(async () => {
  await resetDb()
  await env.DB.prepare('DELETE FROM dice_user_settings').run()
})

function command(name: string, options: Record<string, string> = {}): Interaction {
  return {
    id: '1',
    type: 2,
    application_id: '10',
    token: 'tok',
    guild_id: MOCK_GUILD_ID,
    channel_id: '1',
    member: { user: MEMBER.user, nick: null, roles: MEMBER.roles },
    data: {
      name,
      options: Object.entries(options).map(([key, value]) => ({ name: key, type: 3, value })),
    },
  }
}

const run = (interaction: Interaction): Promise<InteractionResponse> =>
  handleInteraction({
    deps: makeDeps(testDiscord().client),
    bot: 'dice',
    interaction,
    origin: 'https://example.test',
    defer: () => {},
  })

const content = (response: InteractionResponse) => String(response.data?.content ?? '')

describe('ダイスの対応表', () => {
  it('9つ。コマンドの選択肢は、対応表と同じ。対応外のIDは、通常ダイスとして扱う', () => {
    expect(DICE_SYSTEMS).toHaveLength(9)
    const setdice = DICE_COMMANDS.find((c) => c.name === 'setdice')!
    expect(
      (setdice.options[0] as { choices: { value: string }[] }).choices.map((c) => c.value),
    ).toEqual(DICE_SYSTEMS.map((system) => system.id))
    expect(systemOf('SwordWorld2.5').system.className).toBe('SwordWorld2_5')
    expect(systemOf('Nothing')).toMatchObject({ known: false, system: { id: 'DiceBot' } })
    expect(systemOf(null).known).toBe(false)
  })
})

describe('/dice と /d', () => {
  it('公開で返す(通知を抑える)。ロールの文字列を、そのまま見せ、`*` はエスケープする', async () => {
    const response = await run(command('dice', { roll: '2d6+1' }))
    expect(response.type).toBe(4)
    expect(response.data?.flags).toBe(4096)
    expect(content(response)).toMatch(/^>>> 2d6\+1\n⇒ \(2D6\+1\) ＞ \d+\[\d,\d\]\+1 ＞ \d+$/)
    expect(JSON.stringify(response.data?.allowed_mentions)).toBe('{"parse":[]}')

    const short = await run(command('d', { roll: '1d6*2' }))
    expect(content(short)).toContain('>>> 1d6\\*2\n⇒ ')
  })

  it('シークレットダイスは、本人にだけ見える', async () => {
    const response = await run(command('dice', { roll: 'S2d6' }))
    expect(response.data?.flags).toBe(64)
    expect(content(response)).toMatch(/^>>> S2d6\n> ⇒ /)
  })

  it('解釈できない入力は、本人にだけ、現在のダイスと一緒に知らせる', async () => {
    const response = await run(command('dice', { roll: 'こんにちは' }))
    expect(response.data?.flags).toBe(64)
    expect(content(response)).toBe('入力に誤りがあります\n現在のダイス: `通常ダイス`')
  })

  it('設定したシステムで振る(クトゥルフの判定)', async () => {
    await run(command('setdice', { system: 'Cthulhu' }))
    const response = await run(command('dice', { roll: 'CC<=50' }))
    expect(content(response)).toMatch(/⇒ \(1D100<=50\) ＞ \d+ ＞ /)
    const bad = await run(command('dice', { roll: 'こんにちは' }))
    expect(content(bad)).toContain('現在のダイス: `クトゥルフ神話TRPG`')
  })

  it('保存された設定が対応外なら、通常ダイスで振り、本人にだけ知らせる', async () => {
    await env.DB.prepare(
      `INSERT INTO dice_user_settings (discord_id, game_system, updated_at) VALUES (?1, 'Removed', 0)`,
    )
      .bind(MEMBER.user.id)
      .run()
    const response = await run(command('dice', { roll: '2d6' }))
    expect(response.data?.flags).toBe(64)
    expect(content(response)).toContain('対応外なので、通常ダイスで振りました')
  })

  it('100文字を超える入力は、受け付けない', async () => {
    const response = await run(command('dice', { roll: '1'.repeat(101) }))
    expect(content(response)).toBe('エラーが発生しました')
  })
})

describe('/setdice', () => {
  it('選んだシステムを保存する(更新もできる)。対応外の値は、受け付けない', async () => {
    const first = await run(command('setdice', { system: 'SwordWorld2.5' }))
    expect(first.data?.flags).toBe(64)
    expect(content(first)).toBe('使用するダイスを `ソード・ワールド2.5`に設定しました')
    await run(command('setdice', { system: 'NRR' }))
    const rows = await env.DB.prepare(
      'SELECT discord_id, game_system FROM dice_user_settings',
    ).all()
    expect(rows.results).toEqual([{ discord_id: MEMBER.user.id, game_system: 'NRR' }])

    const bad = await run(command('setdice', { system: 'Unknown' }))
    expect(content(bad)).toBe('エラーが発生しました')
  })
})

describe('/info と /help', () => {
  const texts = (response: InteractionResponse) =>
    (response.data?.components as { components: { content: string }[] }[])[0]!.components.map(
      (component) => component.content,
    )

  it('通常ダイスの /info は、案内の行を除き、各行の先頭に - を付ける', async () => {
    const response = await run(command('info'))
    expect(response.data?.flags).toBe(32768 | 64)
    const [head, tail] = texts(response) as [string, string]
    expect(head.startsWith('### 共通ダイス\n>>> - ')).toBe(true)
    expect(head).not.toContain('docs.bcdice.org')
    expect(tail).toBe('詳細は下記URLのコマンドガイドを参照\nhttps://docs.bcdice.org/')
  })

  it('9つのシステムすべてで、/info が、1つのメッセージに収まる', async () => {
    for (const system of DICE_SYSTEMS) {
      await run(command('setdice', { system: system.id }))
      const response = await run(command('info'))
      const all = texts(response)
      expect(all.every((text) => text.length >= 1 && text.length <= 4000)).toBe(true)
      expect(all.join('').length).toBeLessThanOrEqual(4000)
      expect(all[0]).toContain(system.id === 'DiceBot' ? '共通ダイス' : `${system.name} ダイス説明`)
    }
  })

  it('/help は、公開で、対応するシステムを並べる', async () => {
    const response = await run(command('help'))
    expect(response.data?.flags).toBe(32768 | 4096)
    expect(texts(response)[0]).toContain('**対応するシステム**')
    expect(texts(response)[0]).toContain('- `通常ダイス`\n- `クトゥルフ神話TRPG`')
  })
})
