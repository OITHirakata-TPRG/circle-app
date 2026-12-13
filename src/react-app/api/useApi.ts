import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiFetch } from './client'

export type ApiState<T> =
  { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; httpStatus: number }

/** GETで取得して、読み込み中・成功・失敗の状態を返す。`reload` で、やり直す。 */
export function useApi<T>(path: string): { state: ApiState<T>; reload: () => void } {
  const [state, setState] = useState<ApiState<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    apiFetch<T>(path)
      .then((data) => !cancelled && setState({ status: 'ready', data }))
      .catch(
        (error) =>
          !cancelled &&
          setState({ status: 'error', httpStatus: error instanceof ApiError ? error.status : 0 }),
      )
    return () => {
      cancelled = true
    }
  }, [path, attempt])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])
  return { state, reload }
}
