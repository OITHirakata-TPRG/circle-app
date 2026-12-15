// スラッシュコマンドを、サーバー限定のコマンドとして、Botごとに上書き登録する(docs/05-bots.md の8章)。
// 使い方: `pnpm commands:register`(開発用)/ `TARGET=prod pnpm commands:register`(本番)
// 読む値: DISCORD_GUILD_ID、Botごとの DISCORD_APP_ID_* と DISCORD_BOT_TOKEN_*(`scripts/vars.ts`)。トークンは表示しない。
// ロール付与Botは、コマンドがないので、登録しない。

import { DICE_COMMANDS } from '../src/worker/interactions/dice/commands.ts'
import { MAIN_COMMANDS } from '../src/worker/interactions/main/commands.ts'
import { loadVars } from './vars.ts'

const API = 'https://discord.com/api/v10'

type Bot = {
  label: string
  appIdKey: string
  tokenKey: string
  commands: readonly unknown[]
  /** このBotを使わない設定の、変数名(値が `1` のときは、登録しない) */
  disableKey?: string
}

const BOTS: Bot[] = [
  {
    label: '予定管理Bot',
    appIdKey: 'DISCORD_APP_ID_MAIN',
    tokenKey: 'DISCORD_BOT_TOKEN_MAIN',
    commands: MAIN_COMMANDS,
  },
  {
    label: 'ダイスBot',
    appIdKey: 'DISCORD_APP_ID_DICE',
    tokenKey: 'DISCORD_BOT_TOKEN_DICE',
    commands: DICE_COMMANDS,
    disableKey: 'DISABLE_BOT_DICE',
  },
]

async function main(): Promise<void> {
  const vars = loadVars()
  const guildId = vars.DISCORD_GUILD_ID
  if (!guildId) throw new Error('DISCORD_GUILD_ID が設定されていません。')

  for (const bot of BOTS) {
    if (bot.disableKey && vars[bot.disableKey]?.trim() === '1') {
      console.log(
        `${bot.label}: ${bot.disableKey}=1 のため、登録しません(登録済みのコマンドは、消えません)`,
      )
      continue
    }
    const appId = vars[bot.appIdKey]
    const token = vars[bot.tokenKey]
    if (!appId || !token) throw new Error(`${bot.appIdKey} と ${bot.tokenKey} を設定してください。`)

    const response = await fetch(`${API}/applications/${appId}/guilds/${guildId}/commands`, {
      method: 'PUT',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(bot.commands),
    })
    if (!response.ok) {
      // 本文には、トークンは含まれない。ステータスと、Discordのエラーだけを出す
      const body = await response.text().catch(() => '')
      throw new Error(`${bot.label}の登録に失敗しました(${response.status}) ${body.slice(0, 300)}`)
    }
    const registered = (await response.json()) as { name: string }[]
    console.log(`${bot.label}: ${registered.map((command) => `/${command.name}`).join(' ')}`)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
