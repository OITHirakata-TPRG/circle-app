// 開発用の固定データ(docs/07-development.md の4.2)。純粋なデータだけを置く。
// 本番のビルドには含めない(`import.meta.env.DEV` の中でだけ使い、ビルドで取り除く)。

export const DEV_MARKER = 'circle-app:dev-only'

export const MOCK_GUILD_ID = '900000000000000001'
export const MOCK_ADMIN_ROLE_ID = '910000000000000001'
export const MOCK_RANK_ROLE_IDS = {
  1: '910000000000000011',
  2: '910000000000000012',
  3: '910000000000000013',
  4: '910000000000000014',
} as const
export const MOCK_TERM_ROLE_IDS = { 24: '910000000000000024', 25: '910000000000000025' } as const

export const MOCK_ROLES = [
  { id: MOCK_ADMIN_ROLE_ID, name: '管理者', color: 0xe74c3c, position: 10, managed: false },
  { id: MOCK_RANK_ROLE_IDS[4], name: '階級4', color: 0, position: 9, managed: false },
  { id: MOCK_RANK_ROLE_IDS[3], name: '階級3', color: 0, position: 8, managed: false },
  { id: MOCK_RANK_ROLE_IDS[2], name: '階級2', color: 0, position: 7, managed: false },
  { id: MOCK_RANK_ROLE_IDS[1], name: '階級1', color: 0, position: 6, managed: false },
  { id: MOCK_TERM_ROLE_IDS[24], name: '24期', color: 0x3498db, position: 3, managed: false },
  { id: MOCK_TERM_ROLE_IDS[25], name: '25期', color: 0x2ecc71, position: 2, managed: false },
]

export const MOCK_FORUM_ID = '940000000000000001'
export const MOCK_FORUM_TAG_ID = '950000000000000001'

/** 通知先の候補の、固定データ(アクティブ、アーカイブ済み、ロック済み、タグなし、別のチャンネル) */
export const MOCK_THREADS = [
  {
    id: '960000000000000001',
    name: 'キャンペーンA',
    parentId: MOCK_FORUM_ID,
    tagIds: [MOCK_FORUM_TAG_ID],
    archived: false,
    locked: false,
  },
  {
    id: '960000000000000002',
    name: '終わった卓B(アーカイブ済み)',
    parentId: MOCK_FORUM_ID,
    tagIds: [MOCK_FORUM_TAG_ID],
    archived: true,
    locked: false,
  },
  {
    id: '960000000000000003',
    name: 'ロックされた卓C',
    parentId: MOCK_FORUM_ID,
    tagIds: [MOCK_FORUM_TAG_ID],
    archived: false,
    locked: true,
  },
  {
    id: '960000000000000004',
    name: 'タグのない相談',
    parentId: MOCK_FORUM_ID,
    tagIds: [],
    archived: false,
    locked: false,
  },
  {
    id: '960000000000000005',
    name: '別のチャンネルのスレッド',
    parentId: '940000000000000099',
    tagIds: [MOCK_FORUM_TAG_ID],
    archived: false,
    locked: false,
  },
]

/** 設定が空のとき、モックの動作のために補う値。 */
export const MOCK_ENV: Record<string, string> = {
  DISCORD_GUILD_ID: MOCK_GUILD_ID,
  DISCORD_APP_ID_MAIN: '900000000000000002',
  DISCORD_CLIENT_SECRET: 'mock',
  DISCORD_BOT_TOKEN_MAIN: 'mock',
  FORUM_CHANNEL_ID: MOCK_FORUM_ID,
  FORUM_TAG_IDS: JSON.stringify([MOCK_FORUM_TAG_ID]),
  ADMIN_ROLE_ID: MOCK_ADMIN_ROLE_ID,
  RANK_ROLE_MAP: JSON.stringify({
    [MOCK_RANK_ROLE_IDS[1]]: 1,
    [MOCK_RANK_ROLE_IDS[2]]: 2,
    [MOCK_RANK_ROLE_IDS[3]]: 3,
    [MOCK_RANK_ROLE_IDS[4]]: 4,
  }),
}

export type MockMember = {
  user: {
    id: string
    username: string
    global_name: string | null
    avatar: string | null
    bot?: boolean
  }
  nick: string | null
  roles: string[]
}

/** 開発用ログインで選べる人(scripts/seed.sql の users と対応させる)。 */
export const MOCK_MEMBERS: MockMember[] = [
  {
    user: { id: '800000000000000001', username: 'admin', global_name: '管理者さん', avatar: null },
    nick: null,
    roles: [MOCK_ADMIN_ROLE_ID],
  },
  {
    user: { id: '800000000000000002', username: 'gm', global_name: 'GMさん', avatar: null },
    nick: 'GM太郎',
    roles: [MOCK_RANK_ROLE_IDS[3], MOCK_TERM_ROLE_IDS[24]],
  },
  {
    user: { id: '800000000000000003', username: 'member', global_name: '一般さん', avatar: null },
    nick: null,
    roles: [MOCK_RANK_ROLE_IDS[2], MOCK_TERM_ROLE_IDS[24]],
  },
  {
    user: { id: '800000000000000004', username: 'junior', global_name: '下位さん', avatar: null },
    nick: null,
    roles: [MOCK_RANK_ROLE_IDS[1], MOCK_TERM_ROLE_IDS[25]],
  },
  // 階級なし(資格なし。期のロールだけでは、資格にならない)
  {
    user: {
      id: '800000000000000005',
      username: 'norank',
      global_name: '階級なしさん',
      avatar: null,
    },
    nick: null,
    roles: [MOCK_TERM_ROLE_IDS[25]],
  },
  // Bot(対象外)
  {
    user: {
      id: '800000000000000006',
      username: 'somebot',
      global_name: null,
      avatar: null,
      bot: true,
    },
    nick: null,
    roles: [],
  },
]
