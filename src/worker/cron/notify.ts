import { createDeps } from '../services/deps'
import { runHourlyNotify } from '../services/notify'

/** 毎時のCron: 当日(前日)の通知。入口は薄く、本体は `services/` に任せる。 */
export async function handleHourlyNotify(env: Env): Promise<void> {
  await runHourlyNotify(await createDeps(env))
}
