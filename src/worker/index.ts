import app from './app'
import { handleHourlyNotify } from './cron/notify'
import { handleDailySync } from './cron/sync'
import { log } from './lib/log'

// CronはUTC。`wrangler.jsonc` の `triggers.crons` と合わせる
const CRON_HOURLY = '0 * * * *'
const CRON_DAILY = '0 18 * * *'

export type { AppType } from './app'

export default {
  fetch: app.fetch,

  // Cronの入口は、ここの1か所。`controller.cron` で振り分ける
  async scheduled(controller, env, ctx) {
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
