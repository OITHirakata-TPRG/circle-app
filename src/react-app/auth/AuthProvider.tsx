import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { MeResponse } from '../../shared/types'
import { ApiError, apiFetch } from '../api/client'
import { AuthContext, type AuthState } from './context'

/** 全体を囲み、`/api/me` で、ログインの状態を確かめる。 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    apiFetch<MeResponse>('/api/me')
      .then((me) => !cancelled && setState({ status: 'ok', me }))
      .catch((error: unknown) => {
        if (cancelled) return
        if (error instanceof ApiError && error.status === 401)
          setState({ status: 'unauthenticated' })
        else if (error instanceof ApiError && error.status === 503)
          setState({ status: 'maintenance' })
        else setState({ status: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  const value = useMemo(() => ({ state, reload }), [state, reload])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
