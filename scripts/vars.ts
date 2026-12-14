// 設定値の読み込み(Node.jsのスクリプト用)。`TARGET` で、読むファイルを決める。
//   TARGET 未指定または `dev` … `.dev.vars`(ローカルと、開発用のアプリケーションの値)
//   TARGET=prod … `.prod.vars`(本番の値。`.gitignore` に入っている。Gitに入れない)
// 同名の環境変数があれば、そちらを優先する。値(特にトークン)は、表示しない。

import { readFileSync } from 'node:fs'

const BOM = String.fromCharCode(0xfeff) // UTF-8のBOM

/** `KEY=value` の行を読む(コメント行と空行は除く)。ファイルがなければ、空。 */
export function parseVars(text: string): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const raw of text.replace(BOM, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    vars[line.slice(0, eq).trim()] = line
      .slice(eq + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
  }
  return vars
}

export function loadVars(target = process.env.TARGET): Record<string, string | undefined> {
  const name = target === 'prod' ? '.prod.vars' : '.dev.vars'
  let fromFile: Record<string, string> = {}
  try {
    fromFile = parseVars(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'))
  } catch {
    // ファイルがなければ、環境変数だけを使う
  }
  return { ...fromFile, ...process.env }
}
