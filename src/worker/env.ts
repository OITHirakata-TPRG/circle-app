import { z } from 'zod'
import { MOCK_ENV } from './dev/fixtures'
import { log } from './lib/log'

// 環境変数の検証(docs/06-internals.md の3章)。値は、ダッシュボード(ローカルは .dev.vars)で管理する。
// 段階①で使うものだけを必須にする。ロール付与Bot・フォーラム関係は、使う段階(⑤・④)で必須にする。

const jsonString = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((value, ctx) => {
      try {
        return JSON.parse(value) as unknown
      } catch {
        ctx.addIssue({ code: 'custom', message: 'JSONとして読めません' })
        return z.NEVER
      }
    })
    .pipe(schema)

const schema = z.object({
  DISCORD_CLIENT_SECRET: z.string().min(1),
  DISCORD_BOT_TOKEN_MAIN: z.string().min(1),
  // ロール付与Bot(ボタンの押下で、ロールを付与・解除する)。未設定なら、ボタンは「変更できませんでした」になる
  DISCORD_BOT_TOKEN_ROLES: z.string().min(1).optional(),
  DISCORD_GUILD_ID: z.string().regex(/^\d+$/),
  DISCORD_APP_ID_MAIN: z.string().regex(/^\d+$/),
  // ロール付与Botのアプリ ID(= Botのユーザー ID)。パネルで選べるロールを、Botのロールより下に絞るのに使う。未設定なら、絞らない
  DISCORD_APP_ID_ROLES: z.string().regex(/^\d+$/).optional(),
  // Interactionsの署名の検証用(公開鍵。秘密ではない)。Botごと。使うBotの分だけ設定する
  DISCORD_PUBLIC_KEY_MAIN: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional(),
  DISCORD_PUBLIC_KEY_ROLES: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional(),
  DISCORD_PUBLIC_KEY_DICE: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional(),
  ADMIN_ROLE_ID: z.string().regex(/^\d+$/),
  ADMIN_CHANNEL_ID: z.string().regex(/^\d+$/).optional(),
  FORUM_CHANNEL_ID: z.string().regex(/^\d+$/).optional(),
  FORUM_TAG_IDS: jsonString(z.array(z.string().regex(/^\d+$/))).optional(),
  RANK_ROLE_MAP: jsonString(z.record(z.string(), z.number().int().min(1))),
  TERM_ROLE_PREFIX: z.string().default(''),
  TERM_ROLE_SUFFIX: z.string().default('期'),
  TERM_ROLE_MAP: jsonString(z.record(z.string(), z.number().int().min(1))).optional(),
  ALLOWED_COUNTRIES: jsonString(z.array(z.string())).optional(),
  // `off` にすると、Node.jsの期限後の停止を行わない(非常用)
  NODE_EOL_ENFORCE: z.string().optional(),
  // `1` にすると、そのBotを使わない(Interactionsを受けない。ロール付与Botは、管理画面のパネルも使えない)
  DISABLE_BOT_ROLES: z.string().optional(),
  DISABLE_BOT_DICE: z.string().optional(),
  DEV_LOGIN: z.string().optional(),
  DEV_NOW: z.string().optional(),
  DISCORD_MOCK: z.string().optional(),
})

export type AppConfig = {
  guildId: string
  appIdMain: string
  appIdRoles?: string | undefined
  /** Botごとの公開鍵(署名の検証用)。未設定なら、そのBotのInteractionsは受けない */
  publicKeys: { main?: string; roles?: string; dice?: string }
  clientSecret: string
  botTokenMain: string
  botTokenRoles: string | undefined
  adminRoleId: string
  adminChannelId: string | undefined
  /** 通知先の候補にする、フォーラム(未設定なら、通知先は選べない) */
  forumChannelId: string | undefined
  /** 通知先の候補にするタグ(空なら、タグでは絞らない) */
  forumTagIds: string[]
  rankRoleMap: Record<string, number>
  termPrefix: string
  termSuffix: string
  termRoleMap: Record<string, number> | undefined
  allowedCountries: string[]
  /** Node.jsの期限の翌日からの停止が有効か(`NODE_EOL_ENFORCE=off` のときだけ false) */
  nodeEolEnforce: boolean
  /** ロール付与Botを使うか(`DISABLE_BOT_ROLES=1` のときだけ false) */
  rolesBotEnabled: boolean
  /** ダイスBotを使うか(`DISABLE_BOT_DICE=1` のときだけ false) */
  diceBotEnabled: boolean
  /** 開発用のビルドで、`DEV_LOGIN=1` のときだけ true */
  devLogin: boolean
  devNow: string | undefined
  /** 開発用のビルドで、`DISCORD_MOCK=1` のときだけ true */
  discordMock: boolean
}

const cache = new WeakMap<object, AppConfig>()

function readRaw(env: Env): Record<string, string> {
  const source = env as unknown as Record<string, unknown>
  const raw: Record<string, string> = {}
  for (const key of Object.keys(schema.shape)) {
    const value = source[key]
    // TERM_ROLE_PREFIX / SUFFIX だけは、空文字に意味がある(接頭辞・接尾辞なし)
    const keepEmpty = key === 'TERM_ROLE_PREFIX' || key === 'TERM_ROLE_SUFFIX'
    if (typeof value === 'string' && (value !== '' || keepEmpty)) raw[key] = value
  }
  if (import.meta.env.DEV && raw.DISCORD_MOCK === '1') {
    for (const [key, value] of Object.entries(MOCK_ENV)) raw[key] ??= value
  }
  return raw
}

/** 環境変数を検証して返す。不足があれば、何が足りないかをログに出して、例外にする。 */
export function loadEnv(env: Env): AppConfig {
  const cached = cache.get(env)
  if (cached) return cached

  const parsed = schema.safeParse(readRaw(env))
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
    log('env.invalid', { names: names.join(',') })
    throw new Error(`環境変数が不正です: ${names.join(', ')}`)
  }

  const value = parsed.data
  const config: AppConfig = {
    guildId: value.DISCORD_GUILD_ID,
    appIdMain: value.DISCORD_APP_ID_MAIN,
    appIdRoles: value.DISCORD_APP_ID_ROLES,
    publicKeys: {
      main: value.DISCORD_PUBLIC_KEY_MAIN,
      roles: value.DISCORD_PUBLIC_KEY_ROLES,
      dice: value.DISCORD_PUBLIC_KEY_DICE,
    },
    clientSecret: value.DISCORD_CLIENT_SECRET,
    botTokenMain: value.DISCORD_BOT_TOKEN_MAIN,
    botTokenRoles: value.DISCORD_BOT_TOKEN_ROLES,
    adminRoleId: value.ADMIN_ROLE_ID,
    adminChannelId: value.ADMIN_CHANNEL_ID,
    forumChannelId: value.FORUM_CHANNEL_ID,
    forumTagIds: value.FORUM_TAG_IDS ?? [],
    rankRoleMap: value.RANK_ROLE_MAP,
    termPrefix: value.TERM_ROLE_PREFIX,
    termSuffix: value.TERM_ROLE_SUFFIX,
    termRoleMap: value.TERM_ROLE_MAP,
    allowedCountries: value.ALLOWED_COUNTRIES ?? [],
    nodeEolEnforce: value.NODE_EOL_ENFORCE?.trim().toLowerCase() !== 'off',
    rolesBotEnabled: value.DISABLE_BOT_ROLES?.trim() !== '1',
    diceBotEnabled: value.DISABLE_BOT_DICE?.trim() !== '1',
    devLogin: import.meta.env.DEV && value.DEV_LOGIN === '1',
    devNow: import.meta.env.DEV ? value.DEV_NOW : undefined,
    discordMock: import.meta.env.DEV && value.DISCORD_MOCK === '1',
  }
  cache.set(env, config)
  return config
}
