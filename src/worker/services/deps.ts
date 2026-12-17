import { createDiscordClient } from '../discord'
import { createRolesClient } from '../discord/roles'
import type { DiscordClient, RolesClient } from '../discord/types'
import { loadEnv, type AppConfig } from '../env'
import { nowSeconds } from '../lib/clock'

/** サービスが使うものを、まとめて渡す(テストでは、モックに差し替える)。 */
export type Deps = {
  db: D1Database
  discord: DiscordClient
  /** ロール付与Botのトークンで動く操作(ロールの付与・解除) */
  roles: RolesClient
  config: AppConfig
  /** 現在時刻(UNIX秒) */
  now: number
  /** 操作の入口。省略は `web`。`discord` のときは、操作ログの `source` が変わり、管理者ロールはリクエストの値を信じる */
  source?: 'web' | 'discord'
  /** サイトのURL(例 `https://example.com`)。リクエストがあるときだけ。定期処理では、ない */
  origin?: string
}

export async function createDeps(env: Env, origin?: string): Promise<Deps> {
  const config = loadEnv(env)
  return {
    db: env.DB,
    discord: await createDiscordClient(config),
    roles: await createRolesClient(config),
    config,
    now: nowSeconds(env),
    origin,
  }
}
