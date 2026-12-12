import { getCookie } from 'hono/cookie'
import { findUserBySession } from '../db/users'
import { errors } from '../lib/errors'
import { sessionIdOf } from '../services/auth'
import { confirmAdminRole, isAdmin } from '../services/permissions'
import { factory } from './context'

/** ログイン必須。Cookieがない・形式が不正なら、D1に触れずに401。 */
export const requireUser = factory.createMiddleware(async (c, next) => {
  const sessionId = await sessionIdOf(getCookie(c, 'session', 'host'))
  if (!sessionId) throw errors.unauthorized()
  const { db, now } = c.get('deps')
  const user = await findUserBySession(db, sessionId, now)
  if (!user) throw errors.unauthorized()
  c.set('user', user)
  await next()
})

/**
 * 管理者のAPI(`/api/circle/*`)。管理者以外には、存在しないパスと同じ404を返す。
 * 書き込みは、実行のたびに、Discordでロールを再確認する。
 */
export const requireAdmin = factory.createMiddleware(async (c, next) => {
  const user = c.get('user')
  if (!isAdmin(user)) throw errors.notFound()
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    if (!(await confirmAdminRole(c.get('deps'), user))) throw errors.notFound()
  }
  await next()
})
