import { createContext, useContext } from 'react'
import type { MeResponse } from '../../shared/types'

export type AuthState =
  | { status: 'loading' }
  | { status: 'ok'; me: MeResponse }
  | { status: 'unauthenticated' }
  /** APIが503(Node.jsのサポート期限後の停止) */
  | { status: 'maintenance' }
  | { status: 'error' }

export type AuthContextValue = { state: AuthState; reload: () => void }

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('AuthProvider の中で使ってください')
  return value
}

/** ログイン済みの画面の中で使う(ガードが、ログイン済みであることを保証する)。 */
export function useMe(): MeResponse {
  const { state } = useAuth()
  if (state.status !== 'ok') throw new Error('ログイン済みの画面で使ってください')
  return state.me
}
