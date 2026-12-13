import { useEffect, useState } from 'react'
import { LOGIN_ERROR_MESSAGES } from '../../shared/types'
import { ApiError, apiFetch } from '../api/client'
import { useAuth } from '../auth/context'

type DevUser = { discordId: string; label: string }

/**
 * 開発用ログイン(docs/07-development.md の4.1)。開発用のビルドにだけ含まれる(`LoginPage` の `import.meta.env.DEV` の中)。
 * サーバーが、3つの条件を満たさないときは404を返すので、そのときは何も表示しない。
 */
export function DevLogin() {
  const { reload } = useAuth()
  const [users, setUsers] = useState<DevUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiFetch<{ users: DevUser[] }>('/api/dev/users')
      .then((body) => setUsers(body.users))
      .catch(() => setUsers(null))
  }, [])

  if (!users) return null

  async function login(discordId: string) {
    setError(null)
    try {
      await apiFetch('/api/dev/login', { method: 'POST', body: { discordId } })
      reload()
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 400
          ? LOGIN_ERROR_MESSAGES.auth
          : LOGIN_ERROR_MESSAGES.server,
      )
    }
  }

  return (
    <section
      className="mt-8 rounded border border-dashed border-border p-4"
      aria-label="開発用ログイン"
    >
      <h2 className="mb-2 font-bold">開発用ログイン</h2>
      <ul className="space-y-2">
        {users.map((user) => (
          <li key={user.discordId}>
            <button
              type="button"
              onClick={() => void login(user.discordId)}
              className="min-h-11 w-full rounded border border-border px-3 text-left hover:bg-border"
            >
              {user.label}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-danger">
          {error}
        </p>
      )}
    </section>
  )
}
