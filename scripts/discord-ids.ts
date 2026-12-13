// `FORUM_CHANNEL_ID` のフォーラムのタグのIDを、一覧で表示する。
// `FORUM_TAG_IDS` に入れる値を調べるために使う。
// 使い方: `pnpm discord:ids`(`.dev.vars` の DISCORD_BOT_TOKEN_MAIN / FORUM_CHANNEL_ID を読む)
// 読み取りだけ(GET)で、何も変更しない。トークンは表示しない。

import { readFileSync } from 'node:fs'

const API = 'https://discord.com/api/v10'
const VARS_FILE = new URL('../.dev.vars', import.meta.url)
const TYPE_FORUM = 15
const BOM = String.fromCharCode(0xfeff) // UTF-8のBOM

type Tag = { id: string; name: string; moderated?: boolean }
type Channel = { id: string; name: string; type: number; available_tags?: Tag[] }

// `.dev.vars` の `KEY=value` を読む(コメント行と空行は除く。環境変数があれば、そちらを優先する)
function loadVars(): Record<string, string | undefined> {
  const vars: Record<string, string | undefined> = {}
  try {
    const text = readFileSync(VARS_FILE, 'utf8')
    for (const raw of text.replace(BOM, '').split(/\r?\n/)) {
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
  return { ...vars, ...process.env }
}

async function main(): Promise<void> {
  const vars = loadVars()
  const token = vars.DISCORD_BOT_TOKEN_MAIN
  const forumId = vars.FORUM_CHANNEL_ID
  if (!token || !forumId) {
    console.error('`.dev.vars` に、DISCORD_BOT_TOKEN_MAIN と FORUM_CHANNEL_ID を設定してください。')
    process.exit(1)
  }

  const res = await fetch(`${API}/channels/${encodeURIComponent(forumId)}`, {
    headers: { Authorization: `Bot ${token}` },
  })
  if (!res.ok) {
    // 本文にはトークンは含まれない。ステータスと、Discordのエラーだけを出す
    const body = await res.text().catch(() => '')
    throw new Error(`チャンネルの取得に失敗しました(${res.status}) ${body.slice(0, 200)}`)
  }
  const forum = (await res.json()) as Channel
  if (forum.type !== TYPE_FORUM) {
    throw new Error('FORUM_CHANNEL_ID が、フォーラムのチャンネルではありません。')
  }

  const tags = forum.available_tags ?? []
  console.log(`■ ${forum.name} のタグ`)
  if (tags.length === 0) console.log('  (タグがありません)')
  for (const tag of tags) {
    const note = tag.moderated ? '  (管理者のみが付けられるタグ)' : ''
    console.log(`  ${tag.id.padEnd(20)} ${tag.name}${note}`)
  }
  if (tags.length > 0) {
    console.log(`\nFORUM_TAG_IDS の例(全タグ): [${tags.map((t) => `"${t.id}"`).join(', ')}]`)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
