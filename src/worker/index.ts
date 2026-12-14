import app from './app'
import { handleHourlyNotify } from './cron/notify'
import { handleDailySync } from './cron/sync'
import { loadEnv } from './env'
import { nowSeconds } from './lib/clock'
import { log } from './lib/log'
import { getNodeEolStatus, isStopped } from './services/node-eol'

// CronはUTC。`wrangler.jsonc` の `triggers.crons` と合わせる
const CRON_HOURLY = '0 * * * *'
const CRON_DAILY = '0 18 * * *'

export type { AppType } from './app'

export default {
  fetch: app.fetch,

  // Cronの入口は、ここの1か所。`controller.cron` で振り分ける
  async scheduled(controller, env, ctx) {
    // Node.jsのサポート期限の翌日からは、定期処理(同期・通知・削除)も止める
    if (isStopped(getNodeEolStatus({ now: nowSeconds(env), config: loadEnv(env) }))) {
      log('node.eol.stopped', { cron: controller.cron })
      return
    }
    switch (controller.cron) {
      case CRON_DAILY:
        ctx.waitUntil(handleDailySync(env))
        break
      case CRON_HOURLY:
        ctx.waitUntil(handleHourlyNotify(env))
        break
      default:
        log('error.unhandled', { name: 'unknown_cron' })
    }
  },
} satisfies ExportedHandler<Env>
