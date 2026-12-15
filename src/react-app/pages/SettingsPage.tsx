import { useState, type FormEvent } from 'react'
import { apiFetch } from '../api/client'
import { messageOf } from '../api/messages'
import { useApi } from '../api/useApi'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ErrorScreen, LoadingScreen } from '../components/Screens'
import { useToast } from '../components/toast-context'

const field = 'min-h-11 w-full rounded border border-border bg-surface px-2'
const LOGIN_ID = /^[A-Za-z0-9_-]{3,32}$/

/** ログイン設定(`/settings`): ID/Passの、設定・変更・解除。 */
export function SettingsPage() {
  const { state, reload } = useApi<{ loginId: string | null }>('/api/me/password')
  if (state.status === 'loading') return <LoadingScreen />
  if (state.status === 'error') return <ErrorScreen onRetry={reload} />
  return <PasswordSetting current={state.data.loginId} onChanged={reload} />
}

function PasswordSetting({
  current,
  onChanged,
}: {
  current: string | null
  onChanged: () => void
}) {
  const toast = useToast()
  const [loginId, setLoginId] = useState(current ?? '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)

  const length = [...password].length
  const problems = [
    !LOGIN_ID.test(loginId) && 'ログインIDは、半角英数字と - _ で、3〜32文字にしてください',
    (length < 12 || length > 128) && 'パスワードは、12〜128文字にしてください',
    password !== '' &&
      password.toLowerCase() === loginId.toLowerCase() &&
      'パスワードを、ログインIDと同じにはできません',
    password !== confirm && 'パスワードが、確認用と一致しません',
  ].filter((text): text is string => text !== false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || problems.length > 0) return
    setBusy(true)
    try {
      await apiFetch('/api/me/password', { method: 'PUT', body: { loginId, password } })
      toast({ message: current ? 'ログイン設定を変更しました' : 'ID/Passを設定しました' })
      setPassword('')
      setConfirm('')
      onChanged()
    } catch (error) {
      toast({ message: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await apiFetch('/api/me/password', { method: 'DELETE' })
      toast({ message: 'ID/Passを解除しました' })
      setLoginId('')
      setRemoving(false)
      onChanged()
    } catch (error) {
      toast({ message: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="max-w-md space-y-4">
      <h1 className="text-xl font-bold">ログイン設定</h1>
      <p className="text-sm text-muted">
        Discordの代わりに、ID/Passでもログインできます。ログインのたびに、Discordで、サーバーのメンバーであることを確認します。
        パスワードを忘れたときは、Discordでログインして、設定し直してください。
      </p>
      <p>{current ? `現在のログインID: ${current}` : 'ID/Passは、まだ設定していません。'}</p>

      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        <label className="block">
          ログインID(半角英数字と - _、3〜32文字。大文字小文字は区別しません)
          <input
            value={loginId}
            autoComplete="username"
            autoCapitalize="none"
            maxLength={32}
            onChange={(event) => setLoginId(event.target.value)}
            className={field}
          />
        </label>
        <label className="block">
          新しいパスワード(12〜128文字)
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            maxLength={128}
            onChange={(event) => setPassword(event.target.value)}
            className={field}
          />
        </label>
        <label className="block">
          パスワード(確認)
          <input
            type="password"
            value={confirm}
            autoComplete="new-password"
            maxLength={128}
            onChange={(event) => setConfirm(event.target.value)}
            className={field}
          />
        </label>
        {password !== '' && problems.length > 0 && (
          <ul className="list-inside list-disc text-sm text-danger">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={busy || problems.length > 0}
            className="min-h-11 rounded bg-accent px-6 font-bold text-on-accent disabled:opacity-50"
          >
            {current ? '変更する' : '設定する'}
          </button>
          {current && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setRemoving(true)}
              className="min-h-11 rounded border border-danger px-6 text-danger"
            >
              解除する
            </button>
          )}
        </div>
      </form>

      {removing && (
        <ConfirmDialog
          title="ID/Passの解除"
          message="ID/Passでのログインができなくなります。Discordでのログインは、そのまま使えます。よろしいですか?"
          confirmLabel="解除する"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(false)}
        />
      )}
    </section>
  )
}
