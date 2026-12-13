// Discordの、フォーラムのタグ・ロール・チャンネルのIDを、一覧で表示する。
// `FORUM_TAG_IDS` `ADMIN_ROLE_ID` `ADMIN_CHANNEL_ID` `RANK_ROLE_MAP` などに入れる値を調べるために使う。
// 使い方: `pnpm discord:ids`(`.dev.vars` の DISCORD_BOT_TOKEN_MAIN / DISCORD_GUILD_ID / FORUM_CHANNEL_ID を読む)
// 読み取りだけ(GET)で、何も変更しない。トークンは表示しない。

import { readFileSync } from 'node:fs'

const API = 'https://discord.com/api/v10'
const VARS_FILE = new URL('../.dev.vars', import.meta.url)

// `.dev.vars` の `KEY=value` を読む(コメント行と空行は除く。環境変数があれば、そちらを優先する)
function loadVars(): Record<string, string> {
  const vars: Record<string, string> = {}
  try {
    for (const raw of readFileSync(VARS_FILE, 'utf8')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)) {
      const line = raw.trim()
      if (line === '' || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq <= 0) continue
      const value = line
        .slice(eq + 1)
        .trim()
        .replace(/^(['"])(.*)\1$/, '$2')
      vars[line.slice(0, eq).trim()] = value
    }
  } catch {
    // .dev.vars がなければ、環境変数だけを使う
  }
  return { ...vars, ...(process.env as Record<string, string>) }
}

const vars = loadVars()
const token = vars.DISCORD_BOT_TOKEN_MAIN
const guildId = vars.DISCORD_GUILD_ID
const forumId = vars.FORUM_CHANNEL_ID

if (!token || !guildId) {
  console.error('`.dev.vars` に、DISCORD_BOT_TOKEN_MAIN と DISCORD_GUILD_ID を設定してください。')
  process.exit(1)
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bot ${token}` } })
  if (!res.ok) {
    // 本文にはトークンは含まれない。ステータスと、Discordのエラーだけを出す
    const body = await res.text().catch(() => '')
    throw new Error(`GET ${path} が失敗しました(${res.status}) ${body.slice(0, 200)}`)
  }
  return (await res.json()) as T
}

type Tag = { id: string; name: string; moderated?: boolean; emoji_name?: string | null }
type Channel = {
  id: string
  name: string
  type: number
  parent_id?: string | null
  available_tags?: Tag[]
}
type Role = { id: string; name: string; position: number }

const TYPE_FORUM = 15
const TYPE_TEXT = 0

function row(id: string, name: string, note = ''): string {
  return `  ${id.padEnd(20)} ${name}${note ? `  (${note})` : ''}`
}

async function main(): Promise<void> {
  const channels = await get<Channel[]>(`/guilds/${guildId}/channels`)

  // フォーラムとタグ
  const forums = channels.filter((c) => c.type === TYPE_FORUM)
  console.log('■ フォーラム(FORUM_CHANNEL_ID)と、そのタグ(FORUM_TAG_IDS)')
  if (forums.length === 0)
    console.log('  (フォーラムが見つかりません。Botの権限を確認してください)')
  for (const forum of forums) {
    const mark = forum.id === forumId ? '← FORUM_CHANNEL_ID に設定中' : ''
    console.log(row(forum.id, forum.name, mark))
    for (const tag of forum.available_tags ?? []) {
      const note = tag.moderated ? '管理者のみが付けられるタグ' : ''
      console.log(`    タグ ${tag.id.padEnd(20)} ${tag.name}${note ? `  (${note})` : ''}`)
    }
  }
  const current = forums.find((c) => c.id === forumId)
  if (forumId && !current)
    console.log(`  ※ FORUM_CHANNEL_ID(${forumId})のフォーラムは、見つかりません`)
  if (current?.available_tags?.length) {
    const ids = current.available_tags.map((t) => `"${t.id}"`).join(', ')
    console.log(`\n  FORUM_TAG_IDS の例(全タグ): [${ids}]`)
  }

  // ロール
  const roles = (await get<Role[]>(`/guilds/${guildId}/roles`)).sort(
    (a, b) => b.position - a.position,
  )
  console.log('\n■ ロール(ADMIN_ROLE_ID / RANK_ROLE_MAP / TERM_ROLE_MAP)')
  for (const role of roles) console.log(row(role.id, role.name))

  // テキストチャンネル
  console.log('\n■ テキストチャンネル(ADMIN_CHANNEL_ID)')
  for (const ch of channels.filter((c) => c.type === TYPE_TEXT)) console.log(row(ch.id, ch.name))
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
