// ビルドに使うNode.jsのサポート期限(EOL)を、`src/worker/generated/node-eol.json` に書き出す
// (docs/06-internals.md の3.5)。`pnpm build` の中で実行する。**失敗しても、ビルドは失敗させない。**
//
// 日付は、Node.jsの公式のスケジュールから読む。読めなければ、`scripts/node-eol.fallback.json` を使う。
// それにもなければ、日付は null(警告も停止もしない)。
// 日付が変わらないときは、ファイルを書き換えない(ビルドのたびに、差分が出ないようにする)。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const SCHEDULE_URL = 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json'
const OUTPUT = new URL('../src/worker/generated/node-eol.json', import.meta.url)
const FALLBACK = new URL('./node-eol.fallback.json', import.meta.url)

type Result = { major: number; eolDate: string | null; source: 'schedule' | 'fallback' | 'unknown' }

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

async function fromSchedule(major: number): Promise<string | null> {
  try {
    const response = await fetch(SCHEDULE_URL, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) return null
    const schedule = (await response.json()) as Record<string, { end?: unknown }>
    const end = schedule[`v${major}`]?.end
    return isDate(end) ? end : null
  } catch {
    return null
  }
}

function fromFallback(major: number): string | null {
  try {
    const table = JSON.parse(readFileSync(FALLBACK, 'utf8')) as { eol?: Record<string, unknown> }
    const end = table.eol?.[String(major)]
    return isDate(end) ? end : null
  } catch {
    return null
  }
}

async function resolve(): Promise<Result> {
  const major = Number(process.versions.node.split('.')[0])
  const scheduled = await fromSchedule(major)
  if (scheduled) return { major, eolDate: scheduled, source: 'schedule' }
  const fallback = fromFallback(major)
  if (fallback) return { major, eolDate: fallback, source: 'fallback' }
  console.warn(JSON.stringify({ event: 'node.eol.unknown', major }))
  return { major, eolDate: null, source: 'unknown' }
}

const result = await resolve()

const previous = existsSync(OUTPUT)
  ? (JSON.parse(readFileSync(OUTPUT, 'utf8')) as { major?: number; eolDate?: string | null })
  : null
if (previous?.major === result.major && previous.eolDate === result.eolDate) {
  console.log(`node-eol: Node.js ${result.major}(${result.eolDate ?? '不明'})は、変更なし`)
} else {
  mkdirSync(new URL('./', OUTPUT), { recursive: true })
  const body = { ...result, generatedAt: new Date().toISOString() }
  writeFileSync(OUTPUT, `${JSON.stringify(body, null, 2)}\n`)
  console.log(
    `node-eol: Node.js ${result.major} のEOL ${result.eolDate ?? '不明'}(${result.source})を書き出しました`,
  )
}
