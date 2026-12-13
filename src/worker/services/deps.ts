import { createDiscordClient } from '../discord'
import type { DiscordClient } from '../discord/types'
import { loadEnv, type AppConfig } from '../env'
import { nowSeconds } from '../lib/clock'

/** サービスが使うものを、まとめて渡す(テストでは、モックに差し替える)。 */
export type Deps = {
  db: D1Database
  discord: DiscordClient
  config: AppConfig
  /** 現在時刻(UNIX秒) */
  now: number
  /** 操作の入口。省略は `web`。`discord` のときは、操作ログの `source` が変わり、管理者ロールはリクエストの値を信じる */
  source?: 'web' | 'discord'
}

export async function createDeps(env: Env): Promise<Deps> {
  const config = loadEnv(env)
  return { db: env.DB, discord: await createDiscordClient(config), config, now: nowSeconds(env) }
}
