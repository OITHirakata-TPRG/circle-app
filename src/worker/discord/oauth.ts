// OAuth2(ログイン)。アクセストークンは、ユーザー情報の取得にだけ使い、保存せず、破棄する。

const API = 'https://discord.com/api/v10'
const TIMEOUT_MS = 5000

/** ログにだけ残す理由コード(docs/06-internals.md の5.2) */
export type OAuthReason = 'code_invalid' | 'token_exchange_failed' | 'discord_api_error'

export class OAuthError extends Error {
  constructor(readonly reason: OAuthReason) {
    super(reason)
    this.name = 'OAuthError'
  }
}

export function authorizeUrl(options: {
  clientId: string
  redirectUri: string
  state: string
}): string {
  const url = new URL('https://discord.com/oauth2/authorize')
  url.searchParams.set('client_id', options.clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', options.redirectUri)
  url.searchParams.set('scope', 'identify')
  url.searchParams.set('state', options.state)
  return url.toString()
}

async function post(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new OAuthError('token_exchange_failed')
  }
}

/** `code` をアクセストークンに交換する。 */
export async function exchangeCode(options: {
  clientId: string
  clientSecret: string
  code: string
  redirectUri: string
}): Promise<string> {
  const response = await post(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: options.clientId,
      client_secret: options.clientSecret,
      grant_type: 'authorization_code',
      code: options.code,
      redirect_uri: options.redirectUri,
    }),
  })
  // 400(invalid_grant など)は、`code` の不正・期限切れ。それ以外は、Discord側・設定の問題
  if (response.status === 400) throw new OAuthError('code_invalid')
  if (!response.ok) throw new OAuthError('token_exchange_failed')
  const body = (await response.json().catch(() => null)) as { access_token?: unknown } | null
  if (typeof body?.access_token !== 'string') throw new OAuthError('token_exchange_failed')
  return body.access_token
}

/** ログインした人の、DiscordのユーザーIDを得る。 */
export async function fetchDiscordUserId(accessToken: string): Promise<string> {
  const response = await post(`${API}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) throw new OAuthError('discord_api_error')
  const body = (await response.json().catch(() => null)) as { id?: unknown } | null
  if (typeof body?.id !== 'string' || !/^\d+$/.test(body.id)) {
    throw new OAuthError('discord_api_error')
  }
  return body.id
}
