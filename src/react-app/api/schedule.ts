import { useCallback, useEffect, useRef, useState } from 'react'
import { applyPatch, dropLockedOk, groupLocks, isEmptyEntry } from '../../shared/schedule'
import type {
  Lock,
  ScheduleEntry,
  SchedulePatch,
  SchedulePatchResponse,
  ScheduleResponse,
} from '../../shared/types'
import { apiFetch } from './client'

export type ScheduleData = { entries: Record<string, ScheduleEntry>; locks: Lock[] }
export type ScheduleState =
  { status: 'loading' } | { status: 'error' } | ({ status: 'ready' } & ScheduleData)

function withEntry(
  entries: Record<string, ScheduleEntry>,
  date: string,
  entry: ScheduleEntry | null | undefined,
): Record<string, ScheduleEntry> {
  const next = { ...entries }
  if (!entry || isEmptyEntry(entry)) delete next[date]
  else next[date] = entry
  return next
}

/**
 * 自分の予定(期間内)。保存は、操作した時点で、すぐに行う(楽観的な更新)。
 * 画面には先に反映し、失敗したら、元に戻す(例外を投げるので、呼び出し側が、トーストで知らせる)。
 * 同じ日の更新は、順番に送る(応答の順序が、入れ替わらないように)。
 */
export function useMySchedule(from: string, to: string, basePath = '/api/me/schedule') {
  const [state, setState] = useState<ScheduleState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const dataRef = useRef<ScheduleData | null>(null)
  const queues = useRef(new Map<string, Promise<unknown>>())
  const pending = useRef(new Map<string, number>())

  const commit = useCallback((data: ScheduleData) => {
    dataRef.current = data
    setState({ status: 'ready', ...data })
  }, [])

  useEffect(() => {
    let cancelled = false
    apiFetch<ScheduleResponse>(`${basePath}?from=${from}&to=${to}`)
      .then((body) => {
        if (cancelled) return
        commit({
          entries: Object.fromEntries(body.entries.map((entry) => [entry.date, entry])),
          locks: body.locks,
        })
      })
      .catch(() => !cancelled && setState({ status: 'error' }))
    return () => {
      cancelled = true
    }
  }, [from, to, basePath, attempt, commit])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  const update = useCallback(
    (date: string, patch: SchedulePatch): Promise<void> => {
      const data = dataRef.current
      if (!data) return Promise.resolve()
      const before = data.entries[date]
      const slots = groupLocks(data.locks).get(date)
      const { patch: allowed } = dropLockedOk(patch, {
        day: (slots?.day.length ?? 0) > 0,
        night: (slots?.night.length ?? 0) > 0,
      })
      commit({ ...data, entries: withEntry(data.entries, date, applyPatch(before, date, allowed)) })

      pending.current.set(date, (pending.current.get(date) ?? 0) + 1)
      const send = async () => {
        try {
          const result = await apiFetch<SchedulePatchResponse>(`${basePath}/${date}`, {
            method: 'PATCH',
            body: patch,
          })
          // 後続の更新が、まだ待っているときは、サーバーの応答で上書きしない(表示が、後戻りしないように)
          if ((pending.current.get(date) ?? 1) <= 1 && dataRef.current) {
            commit({
              ...dataRef.current,
              entries: withEntry(dataRef.current.entries, date, result.entry),
            })
          }
        } catch (error) {
          if (dataRef.current) {
            commit({
              ...dataRef.current,
              entries: withEntry(dataRef.current.entries, date, before),
            })
          }
          throw error
        } finally {
          pending.current.set(date, (pending.current.get(date) ?? 1) - 1)
        }
      }
      const previous = queues.current.get(date) ?? Promise.resolve()
      const run = previous.then(send, send)
      queues.current.set(
        date,
        run.catch(() => undefined),
      )
      return run
    },
    [commit, basePath],
  )

  return { state, update, reload }
}
