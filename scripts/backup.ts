// D1のバックアップ(SQL)を、`backups/`(Git管理外)に保存する(docs/08-operations.md の7.1)。
// 使い方: `pnpm db:backup`(本番)/ `TARGET=dev pnpm db:backup`(開発用)
// 本番のマイグレーションの前に、必ず取る。ファイルには、ユーザーのIDと予定が含まれる。公開の場所に置かない。

import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const target = process.env.TARGET === 'dev' ? 'dev' : 'prod'
const stamp = new Date().toISOString().replace(/[:.]/g, '-') // UTCの日時。ファイル名に使えない文字を置き換える
const output = `backups/${target}-${stamp}.sql`

mkdirSync('backups', { recursive: true })
const envArgs = target === 'dev' ? ['--env', 'dev'] : []
console.log(`${target} のD1を、${output} に保存します。`)
execFileSync(
  'pnpm',
  ['exec', 'wrangler', 'd1', 'export', 'DB', ...envArgs, '--remote', '--output', output],
  { stdio: 'inherit' },
)
console.log('保存しました。Gitには入れず、手元と、もう1か所に保管してください。')
