import { createDeps } from '../services/deps'
import { runDailySync } from '../services/sync'

/** 毎日3:00(JST)のCron: メンバー・ロールの同期と、削除。入口は薄く、本体は `services/` に任せる。 */
export async function handleDailySync(env: Env): Promise<void> {
  await runDailySync(await createDeps(env))
}
