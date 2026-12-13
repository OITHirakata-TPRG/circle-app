// APIの呼び出し。画面からは、`worker/` の実コードを読み込まない(型は `shared/` に置く)。

export class ApiError extends Error {
  constructor(
    /** HTTPのステータス。通信できなかったときは 0 */
    readonly status: number,
    /** APIのエラーコード(docs/04-api.md の1.6) */
    readonly code: string,
  ) {
    super(code)
    this.name = 'ApiError'
  }
}

export async function apiFetch<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new ApiError(0, 'network')
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null
    throw new ApiError(response.status, body?.error?.code ?? 'server_error')
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
