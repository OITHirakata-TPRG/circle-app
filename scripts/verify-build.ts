// 本番のビルドに、開発用の機能が含まれていないことを確かめる(docs/07-development.md の4.4)。
// `pnpm build` のあとに実行する。含まれていたら、失敗させる。

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// 開発用のコード・データにだけ現れる文字列
const FORBIDDEN = [
  '/api/dev', // 開発用ログイン・Cronの手動実行のルート
  'mock.discord.post', // Discordのモック
  'circle-app:dev-only', // 開発用の目印(src/worker/dev/fixtures.ts)
  '800000000000000001', // モックのメンバー
]

const distDir = new URL('../dist', import.meta.url).pathname
const workerDirs = readdirSync(distDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== 'client')
  .map((entry) => join(distDir, entry.name))

const bundles = workerDirs.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => join(dir, name)),
)

if (bundles.length === 0) {
  console.error('Workerのビルド成果物が見つかりません。先に `pnpm build` を実行してください。')
  process.exit(1)
}

let failed = false
for (const file of bundles) {
  const source = readFileSync(file, 'utf8')
  for (const marker of FORBIDDEN) {
    if (source.includes(marker)) {
      console.error(`本番のビルドに、開発用の機能が含まれています: ${file}(${marker})`)
      failed = true
    }
  }
}
if (failed) process.exit(1)
console.log(`開発用の機能は、本番のビルドに含まれていません(${bundles.length} ファイルを確認)`)
