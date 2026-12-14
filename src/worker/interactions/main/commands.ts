// 予定管理Botのコマンドの定義(docs/05-bots.md の3章)。登録のスクリプト(`scripts/register-commands.ts`)と、処理が、共用する。
// スクリプトが、Node.jsで直接読み込むので、他のファイルをimportしない。

const STRING = 3
const INTEGER = 4
const USER = 6
const CHANNEL = 7
const GUILD_PUBLIC_THREAD = 11

/** `/table` で、メンバーとして指定できる人数(`member1` 〜)。オプションは、1つのコマンドに25個まで */
export const TABLE_MEMBER_OPTIONS = 5

export const MAIN_COMMANDS = [
  {
    name: 'table',
    description: '卓を作成します',
    contexts: [0],
    options: [
      {
        type: STRING,
        name: 'name',
        description: '卓の名前',
        required: true,
        min_length: 1,
        max_length: 50,
      },
      {
        type: CHANNEL,
        name: 'channel',
        description: '通知先のスレッド(省略すると、このチャンネル)',
        channel_types: [GUILD_PUBLIC_THREAD],
      },
      // 作成した人のほかに、メンバーに入れる人(最大 TABLE_MEMBER_OPTIONS 人)
      ...Array.from({ length: TABLE_MEMBER_OPTIONS }, (_, index) => ({
        type: USER,
        name: `member${index + 1}`,
        description: 'メンバーに入れる人',
      })),
    ],
  },
  {
    name: 'add',
    description: '予定を確定します',
    contexts: [0],
    options: [
      {
        type: INTEGER,
        name: 'day',
        description: '日',
        required: true,
        min_value: 1,
        max_value: 31,
      },
      {
        type: INTEGER,
        name: 'hour',
        description: '開始の時',
        required: true,
        min_value: 0,
        max_value: 23,
      },
      {
        type: INTEGER,
        name: 'month',
        description: '月(省略すると、今月)',
        min_value: 1,
        max_value: 12,
      },
      {
        type: INTEGER,
        name: 'minute',
        description: '開始の分(省略すると、0)',
        min_value: 0,
        max_value: 59,
      },
      { type: STRING, name: 'table', description: '卓', autocomplete: true },
    ],
  },
  {
    name: 'remove',
    description: '予定を取り消します',
    contexts: [0],
    options: [
      {
        type: STRING,
        name: 'session',
        description: '取り消す予定',
        required: true,
        autocomplete: true,
      },
    ],
  },
  {
    name: 'end-table',
    description: '卓を終了にします',
    contexts: [0],
    options: [{ type: STRING, name: 'table', description: '終了にする卓', autocomplete: true }],
  },
  { name: 'help', description: 'このBotの説明と、コマンドの一覧を表示します', contexts: [0] },
] as const
