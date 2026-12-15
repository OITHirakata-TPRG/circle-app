import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { apiFetch } from '../api/client'
import { messageOf } from '../api/messages'
import { useAuth } from '../auth/context'

const field = 'min-h-11 w-full rounded border border-border bg-surface px-2'

/** ID/Passでのログイン。失敗の理由は出さず、「認証に失敗しました」にする(docs/01-functional.md の3.3)。 */
export function PasswordLogin({ next }: { next: string }) {
  const { reload } = useAuth()
  const navigate = useNavigate()
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await apiFetch('/api/auth/password', { method: 'POST', body: { loginId, password } })
      reload()
      void navigate(next, { replace: true })
    } catch (failure) {
      setError(messageOf(failure))
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="space-y-3 border-t border-border pt-6"
    >
      <h2 className="font-bold">ID/Passでログイン</h2>
      <label className="block">
        ログインID
        <input
          value={loginId}
          autoComplete="username"
          autoCapitalize="none"
          maxLength={64}
          onChange={(event) => setLoginId(event.target.value)}
          className={field}
        />
      </label>
      <label className="block">
        パスワード
        <input
          type="password"
          value={password}
          autoComplete="current-password"
          maxLength={256}
          onChange={(event) => setPassword(event.target.value)}
          className={field}
        />
      </label>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || loginId === '' || password === ''}
        className="min-h-11 w-full rounded border border-border px-6 font-medium disabled:opacity-50"
      >
        ログイン
      </button>
      <p className="text-sm text-muted">
        ID/Passは、Discordでログインして、「ログイン設定」で設定できます。
      </p>
    </form>
  )
}
