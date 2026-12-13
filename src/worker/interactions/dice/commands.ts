// ダイスBotのコマンドの定義(docs/05-bots.md の5章)。登録のスクリプトと、処理が、共用する。
// スクリプトが、Node.jsで直接読み込むので、importは、`.ts` の拡張子つきで、依存のないファイルだけにする。

import { DICE_SYSTEMS } from './systems.ts'

const STRING = 3

const rollOption = {
  type: STRING,
  name: 'roll',
  description: 'ダイスのコマンド(例: 2d6)',
  required: true,
  min_length: 1,
  max_length: 100,
}

export const DICE_COMMANDS = [
  { name: 'dice', description: 'ダイスを振ります', contexts: [0], options: [rollOption] },
  { name: 'd', description: '/dice の短縮です', contexts: [0], options: [rollOption] },
  {
    name: 'setdice',
    description: '自分の、既定のダイスシステムを変更します',
    contexts: [0],
    options: [
      {
        type: STRING,
        name: 'system',
        description: 'ダイスシステム',
        required: true,
        choices: DICE_SYSTEMS.map((system) => ({ name: system.name, value: system.id })),
      },
    ],
  },
  {
    name: 'info',
    description: 'いま設定しているシステムの、コマンドの説明を表示します',
    contexts: [0],
  },
  { name: 'help', description: 'このBotの説明と、コマンドの一覧を表示します', contexts: [0] },
] as const
