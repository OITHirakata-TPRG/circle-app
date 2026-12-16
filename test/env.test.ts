import { describe, expect, it } from 'vitest'
import { loadEnv } from '../src/worker/env'

const base = {
  DISCORD_CLIENT_SECRET: 'secret',
  DISCORD_BOT_TOKEN_MAIN: 'token',
  DISCORD_GUILD_ID: '1',
  DISCORD_APP_ID_MAIN: '2',
  ADMIN_ROLE_ID: '3',
  RANK_ROLE_MAP: '{"10":1,"11":2}',
}

// テスト用に、必要な変数だけを持つ偽の Env を作る
const make = (extra: Record<string, string> = {}) => ({ ...base, ...extra }) as unknown as Env

describe('loadEnv', () => {
  it('必須の変数が揃っていれば、設定を返す(期の表記の既定は、接頭辞なし・接尾辞「期」)', () => {
    const config = loadEnv(make())
    expect(config.rankRoleMap).toEqual({ '10': 1, '11': 2 })
    expect(config.termPrefix).toBe('')
    expect(config.termSuffix).toBe('期')
    expect(config.allowedCountries).toEqual([])
  })

  it('接頭辞・接尾辞の空文字は、そのまま使う', () => {
    const config = loadEnv(make({ TERM_ROLE_SUFFIX: '' }))
    expect(config.termSuffix).toBe('')
  })

  it('不足があれば、変数の名前を含むエラーにする(値は含めない)', () => {
    expect(() => loadEnv(make({ DISCORD_BOT_TOKEN_MAIN: '' }))).toThrow(/DISCORD_BOT_TOKEN_MAIN/)
    expect(() => loadEnv(make({ RANK_ROLE_MAP: 'not json' }))).toThrow(/RANK_ROLE_MAP/)
  })

  it('DISABLE_BOT_ROLES / DISABLE_BOT_DICE は、1 のときだけ、そのBotを無効にする', () => {
    const none = loadEnv(make())
    expect([none.rolesBotEnabled, none.diceBotEnabled]).toEqual([true, true])
    const off = loadEnv(make({ DISABLE_BOT_ROLES: '1', DISABLE_BOT_DICE: ' 1 ' }))
    expect([off.rolesBotEnabled, off.diceBotEnabled]).toEqual([false, false])
    const other = loadEnv(make({ DISABLE_BOT_ROLES: '0', DISABLE_BOT_DICE: '' }))
    expect([other.rolesBotEnabled, other.diceBotEnabled]).toEqual([true, true])
  })

  it('任意の変数が空文字なら、未設定として扱う', () => {
    const config = loadEnv(make({ TERM_ROLE_MAP: '', ADMIN_CHANNEL_ID: '' }))
    expect(config.termRoleMap).toBeUndefined()
    expect(config.adminChannelId).toBeUndefined()
  })
})
