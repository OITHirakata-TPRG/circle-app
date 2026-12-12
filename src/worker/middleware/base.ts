import { bodyLimit } from 'hono/body-limit'
import { loadEnv } from '../env'
import { AppError, errors } from '../lib/errors'
import { createDeps } from '../services/deps'
import { factory } from './context'

/** `/api/*` の全応答に付けるヘッダー(docs/06-internals.md の12.1)。画面(静的ファイル)は `public/_headers`。 */
export const apiHeaders = factory.createMiddleware(async (c, next) => {
  await next()
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
  c.header('Cache-Control', 'no-store')
})

/** サービスに渡すもの(設定、DB、Discord、現在時刻)を、リクエストごとに作る。 */
export const withDeps = factory.createMiddleware(async (c, next) => {
  c.set('deps', await createDeps(c.env))
  await next()
})

/**
 * 国別の制限(既定は無効。`ALLOWED_COUNTRIES` を設定したときだけ)。`/api/*` だけが対象。
 * ローカルの開発では、国の情報がないので、判定しない。
 */
export const countryGate = factory.createMiddleware(async (c, next) => {
  const { allowedCountries } = loadEnv(c.env)
  const country = (c.req.raw as { cf?: { country?: string } }).cf?.country
  if (allowedCountries.length > 0 && country && !allowedCountries.includes(country)) {
    throw errors.forbidden()
  }
  await next()
})

const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

/** CSRF対策: 書き込みは、`Origin` がリクエストのURLのオリジンと一致しなければ、403(docs/06-internals.md の12.3)。 */
export const originCheck = factory.createMiddleware(async (c, next) => {
  if (WRITE_METHODS.has(c.req.method)) {
    const origin = c.req.header('Origin')
    if (!origin || origin !== new URL(c.req.url).origin) throw errors.forbidden()
  }
  await next()
})

/** リクエストの本文は、10KBまで。 */
export const limitBody = bodyLimit({
  maxSize: 10 * 1024,
  onError: () => {
    throw new AppError(413, 'payload_too_large', 'リクエストが大きすぎます')
  },
})
