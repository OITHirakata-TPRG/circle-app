// 認証(docs/04-api.md の3.1〜3.3、docs/06-internals.md の5章)。薄く保ち、判定と書き込みは `services/auth` に任せる。

import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { deleteSession } from '../db/sessions'
import { authorizeUrl, exchangeCode, fetchDiscordUserId, OAuthError } from '../discord/oauth'
import { randomToken, timingSafeEqual } from '../lib/crypto'
import { log } from '../lib/log'
import { requireUser } from '../middleware/auth'
import type { AppEnv } from '../middleware/context'
import { withDeps } from '../middleware/base'
import { limitByIp } from '../middleware/rate-limit'
import {
  AuthFailure,
  loginErrorOf,
  loginWithDiscordId,
  SESSION_SECONDS,
  sessionIdOf,
  type AuthFailureReason,
} from '../services/auth'
import { findUserBySession } from '../db/users'

const STATE_COOKIE = 'oauth_state'
const STATE_SECONDS = 10 * 60
const NEXT_MAX_LENGTH = 200

/**
 * ログイン後の戻り先。`/` で始まり、`//` や `\` を含まず、長さに上限のある相対パスだけを許可する。
 * それ以外は `/`。
 */
export function sanitizeNext(next: string | undefined | null): string {
  if (!next || next.length > NEXT_MAX_LENGTH) return '/'
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/'
  // 制御文字(改行など)は、リダイレクトに使わせない
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/'
  return next
}

function parseStateCookie(raw: string | undefined): { state: string; next: string } | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { state?: unknown; next?: unknown }
    if (typeof parsed.state !== 'string' || typeof parsed.next !== 'string') return null
    return { state: parsed.state, next: sanitizeNext(parsed.next) }
  } catch {
    return null
  }
}

const cookieBase = {
  prefix: 'host',
  secure: true,
  httpOnly: true,
  sameSite: 'Lax',
  path: '/',
} as const

export const authRoutes = new Hono<AppEnv>()
  .use('*', withDeps)
  // 認証前のAPIは、IPアドレスで、緩く制限する
  .use('/login', limitByIp('AUTH_LIMITER'))
  .use('/callback', limitByIp('AUTH_LIMITER'))

  // 3.1: `state` を作り、Cookieに保存して、Discordの認可画面へ302
  .get('/login', async (c) => {
    const { db, now, config } = c.get('deps')
    const sessionId = await sessionIdOf(getCookie(c, 'session', 'host'))
    if (sessionId && (await findUserBySession(db, sessionId, now))) return c.redirect('/')

    const state = randomToken()
    setCookie(c, STATE_COOKIE, JSON.stringify({ state, next: sanitizeNext(c.req.query('next')) }), {
      ...cookieBase,
      maxAge: STATE_SECONDS,
    })
    return c.redirect(
      authorizeUrl({
        clientId: config.appIdMain,
        redirectUri: `${new URL(c.req.url).origin}/api/auth/callback`,
        state,
      }),
    )
  })

  // 3.2: `state` の照合が最初。不一致なら、Discordに問い合わせない
  .get('/callback', async (c) => {
    const deps = c.get('deps')
    const stored = parseStateCookie(getCookie(c, STATE_COOKIE, 'host'))
    // `state` のCookieは、成功・失敗に関わらず削除する
    deleteCookie(c, STATE_COOKIE, { prefix: 'host', secure: true, path: '/' })

    const country = (c.req.raw as { cf?: { country?: string } }).cf?.country
    const fail = (reason: AuthFailureReason, discordId?: string) => {
      log('auth.fail', { reason, discordId, country })
      // 2種類の失敗で、画面とレスポンスの形を同じにする
      return c.redirect(`/login?error=${loginErrorOf(reason)}`)
    }

    const state = c.req.query('state')
    if (!stored || !state || !timingSafeEqual(state, stored.state)) return fail('state_mismatch')
    if (c.req.query('error') === 'access_denied') return fail('access_denied')
    const code = c.req.query('code')
    if (!code) return fail('code_invalid')

    try {
      const accessToken = await exchangeCode({
        clientId: deps.config.appIdMain,
        clientSecret: deps.config.clientSecret,
        code,
        redirectUri: `${new URL(c.req.url).origin}/api/auth/callback`,
      })
      // アクセストークンは、ユーザーの識別にだけ使い、保存せず、破棄する
      const discordId = await fetchDiscordUserId(accessToken)
      const { token } = await loginWithDiscordId(deps, discordId, getCookie(c, 'session', 'host'))
      setCookie(c, 'session', token, { ...cookieBase, maxAge: SESSION_SECONDS })
      log('auth.ok', { discordId })
      return c.redirect(stored.next)
    } catch (error) {
      if (error instanceof AuthFailure) return fail(error.reason, error.discordId)
      if (error instanceof OAuthError) return fail(error.reason)
      return fail('unknown')
    }
  })

  // 3.3: 現在のセッションだけを削除する
  .post('/logout', requireUser, async (c) => {
    const sessionId = await sessionIdOf(getCookie(c, 'session', 'host'))
    if (sessionId) await deleteSession(c.get('deps').db, sessionId)
    deleteCookie(c, 'session', { prefix: 'host', secure: true, path: '/' })
    return c.body(null, 204)
  })
