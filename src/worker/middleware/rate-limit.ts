import { errors } from '../lib/errors'
import { log } from '../lib/log'
import { factory } from './context'

type Limiter = 'AUTH_LIMITER' | 'READ_LIMITER' | 'WRITE_LIMITER' | 'DISCORD_LIMITER'

// bindingは、厳密な上限ではなく、緩いフィルタ(docs/06-internals.md の12.5)。窓は、すべて60秒
const RETRY_AFTER_SECONDS = 60

function country(c: { req: { raw: Request } }): string | undefined {
  return (c.req.raw as { cf?: { country?: string } }).cf?.country
}

async function check(
  limiter: RateLimit | undefined,
  name: Limiter,
  key: string,
  request: { req: { raw: Request } },
) {
  if (!limiter) return
  const { success } = await limiter.limit({ key })
  if (!success) {
    log('ratelimit.hit', { kind: name, country: country(request) })
    throw errors.rateLimited(RETRY_AFTER_SECONDS)
  }
}

/** 認証前(`/api/auth/*`): キーはIPアドレス。複数の人で共有されることがあるので、ここだけに使う。 */
export const limitByIp = (name: 'AUTH_LIMITER') =>
  factory.createMiddleware(async (c, next) => {
    await check(c.env[name], name, c.req.header('CF-Connecting-IP') ?? 'unknown', c)
    await next()
  })

/** 認証済み: キーはユーザーID。読み取り(GET)と書き込みで、別のbindingを使う。 */
export const limitByUser = factory.createMiddleware(async (c, next) => {
  const read = c.req.method === 'GET' || c.req.method === 'HEAD'
  const name = read ? 'READ_LIMITER' : 'WRITE_LIMITER'
  await check(c.env[name], name, c.get('user').id, c)
  await next()
})

/** Discord APIを呼ぶもの(同期など)。 */
export const limitDiscord = factory.createMiddleware(async (c, next) => {
  await check(c.env.DISCORD_LIMITER, 'DISCORD_LIMITER', c.get('user').id, c)
  await next()
})
