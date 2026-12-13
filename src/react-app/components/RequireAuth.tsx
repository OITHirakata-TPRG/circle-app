import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/context'
import { Layout } from './Layout'
import { ErrorScreen, LoadingScreen, MaintenanceScreen } from './Screens'

/** 全体を囲むガード: 未ログイン(401)なら `/login` へ移す。ログイン前に開こうとしたURLは、`next` として保持する。 */
export function RequireAuth() {
  const { state, reload } = useAuth()
  const location = useLocation()

  switch (state.status) {
    case 'loading':
      return <LoadingScreen />
    case 'unauthenticated': {
      const next = encodeURIComponent(location.pathname + location.search)
      return <Navigate to={`/login?next=${next}`} replace />
    }
    case 'maintenance':
      return <MaintenanceScreen />
    case 'error':
      return <ErrorScreen onRetry={reload} />
    case 'ok':
      return <Layout />
  }
}
