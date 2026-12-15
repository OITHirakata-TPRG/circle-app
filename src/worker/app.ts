import { Hono } from 'hono'
import { DiscordError } from './discord/types'
import { AppError } from './lib/errors'
import { log } from './lib/log'
import { apiHeaders, countryGate, limitBody, nodeEolGate, originCheck } from './middleware/base'
import type { AppEnv } from './middleware/context'
import { authRoutes } from './routes/auth'
import { calendarRoutes } from './routes/calendar'
import { circleRoutes } from './routes/circle'
import { discordRoutes } from './routes/discord'
import { gameRoutes } from './routes/games'
import { homeRoutes } from './routes/home'
import { interactionRoutes } from './routes/interactions'
import { meRoutes } from './routes/me'
import { userRoutes } from './routes/users'

const errorBody = (code: string, message: string, reason?: string) => ({
  error: reason ? { code, message, reason } : { code, message },
})

// 型を、画面と共有するため、`.route()` を、つなげて書く(`AppType`)
const routes = new Hono<AppEnv>()
  .route('/api/auth', authRoutes)
  .route('/api/me', meRoutes)
  .route('/api/home', homeRoutes)
  .route('/api/games', gameRoutes)
  .route('/api/calendar', calendarRoutes)
  .route('/api/discord', discordRoutes)
  .route('/api/users', userRoutes)
  .route('/api/circle', circleRoutes)

// 開発用の機能は、開発用のビルドにだけ含める(本番のビルドでは、この分岐ごと取り除かれる)
const devRoutes = import.meta.env.DEV ? (await import('./dev/routes')).devRoutes : undefined

const app = new Hono<AppEnv>()
  .use('/api/*', apiHeaders, nodeEolGate, countryGate, originCheck, limitBody)
  .route('/', routes)

if (devRoutes) app.route('/api/dev', devRoutes)

// DiscordのInteractions(署名の検証が、認証の代わり。`/api/*` のミドルウェアは通らない)
app.use('/interactions/*', nodeEolGate)
app.route('/interactions', interactionRoutes)

// 未知の `/api/*` は、JSONの404
app
  .all('/api/*', (c) => c.json(errorBody('not_found', '見つかりませんでした'), 404))
  .onError((error, c) => {
    if (error instanceof AppError) {
      return c.json(errorBody(error.code, error.message, error.reason), error.status, error.headers)
    }
    // Discordの失敗は、利用者には `discord_error`(502)として見せる。理由コードは、ログにだけ残す
    if (error instanceof DiscordError) {
      log('discord.error', { reason: error.reason })
      return c.json(errorBody('discord_error', 'Discordとの通信に失敗しました'), 502)
    }
    // 詳細は返さず、ログにだけ残す(例外の内容には、値が含まれることがあるので、名前だけ)
    log('error.unhandled', { name: error.name })
    return c.json(errorBody('server_error', 'エラーが発生しました'), 500)
  })

export type AppType = typeof routes
export default app
