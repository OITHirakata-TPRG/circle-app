import { createDeps } from '../services/deps'
import { notifyNodeEol } from '../services/node-eol'
import { runDailySync } from '../services/sync'

/** 毎日3:00(JST)のCron: メンバー・ロールの同期と、削除。入口は薄く、本体は `services/` に任せる。 */
export async function handleDailySync(env: Env): Promise<void> {
  const deps = await createDeps(env)
  await runDailySync(deps)
  // Node.jsのサポート期限が近いときの、管理用チャンネルへの通知(しきい値ごとに1回)
  await notifyNodeEol(deps)
}
