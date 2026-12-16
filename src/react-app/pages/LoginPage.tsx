import { Navigate, useSearchParams } from 'react-router'
import { sanitizeNext } from '../../shared/next'
import { LOGIN_ERROR_MESSAGES, type LoginError } from '../../shared/types'
import { useAuth } from '../auth/context'
import { DevLogin } from '../components/DevLogin'
import { PasswordLogin } from '../components/PasswordLogin'
import { LoadingScreen, MaintenanceScreen } from '../components/Screens'

/** `error` は、決まった値だけを、文言に対応させる(クエリの文字列を、そのまま表示しない)。 */
function messageOf(error: string | null): string | null {
  if (error === 'auth' || error === 'server') return LOGIN_ERROR_MESSAGES[error as LoginError]
  return null
}

export function LoginPage() {
  const { state } = useAuth()
  const [params] = useSearchParams()
  const next = sanitizeNext(params.get('next'))
  const message = messageOf(params.get('error'))

  // すでにログイン済みなら、戻り先(なければ `/`)へ移す
  if (state.status === 'ok') return <Navigate to={next} replace />
  if (state.status === 'loading') return <LoadingScreen />
  if (state.status === 'maintenance') return <MaintenanceScreen />

  return (
    <main className="mx-auto max-w-md space-y-6 px-4 py-16">
      <h1 className="flex justify-center text-4xl font-bold">予定管理</h1>
      {message && (
        <p role="alert" className="rounded border border-danger p-3 text-danger">
          {message}
        </p>
      )}
      {/* リンク(GET)で遷移する。フォーム送信にしない */}
      <a
        href={`/api/auth/login?next=${encodeURIComponent(next)}`}
        className="flex min-h-11 items-center justify-center rounded bg-accent px-6 font-medium text-on-accent"
      >
        Discordでログイン
      </a>
      <PasswordLogin next={next} />
      {import.meta.env.DEV && <DevLogin />}
    </main>
  )
}
