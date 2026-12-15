import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  addDays,
  eachDate,
  endOfMonth,
  formatYearMonth,
  startOfNextMonth,
  todayJst,
  weekdayOf,
} from '../../../shared/time'
import type { CalendarSession, ScheduleResponse } from '../../../shared/types'
import { useApi } from '../../api/useApi'
import { CalendarCell } from './CalendarCell'
import { FRAME, MONTH_PATTERN, WEEKDAYS, weekdayTone } from './calendar-style'
import { DayDetail } from './DayDetail'

/**
 * ホームのカレンダー(月単位。日曜始まり)。進行中の卓の、確定済みの回を、日ごとに、昼と夜の2段で表示する。
 * PC: 各日に、昼・夜ごとの卓名と時刻。スマホ: 昼夜を分けない卓名だけ。日付をタップすると、下に、その日の一覧。
 */
export function Calendar() {
  const [params, setParams] = useSearchParams()
  const [today] = useState(() => todayJst(Math.floor(Date.now() / 1000)))
  const requested = params.get('month')
  const month = requested && MONTH_PATTERN.test(requested) ? requested : today.slice(0, 7)
  const first = `${month}-01`
  const gridFrom = addDays(first, -weekdayOf(first))
  const lastOfMonth = endOfMonth(first)
  const gridTo = addDays(lastOfMonth, 6 - weekdayOf(lastOfMonth))
  const dates = useMemo(() => eachDate(gridFrom, gridTo), [gridFrom, gridTo])

  const calendar = useApi<{ sessions: CalendarSession[] }>(
    `/api/calendar?from=${gridFrom}&to=${gridTo}`,
  )
  const mine = useApi<ScheduleResponse>(`/api/me/schedule?from=${gridFrom}&to=${gridTo}`)
  // 日付(セル)をタップしたときに、下に出す日。初めは、今日(その月にないときは、1日)
  const [picked, setPicked] = useState<string | null>(null)
  // 前後の月の日(グリッドに出ている日)も、選べる。月を移動したら、選びなおし
  const selected =
    picked && dates.includes(picked) ? picked : today.startsWith(month) ? today : first

  const sessionsByDate = useMemo(() => {
    const byDate = new Map<string, CalendarSession[]>()
    if (calendar.state.status === 'ready') {
      for (const session of calendar.state.data.sessions) {
        byDate.set(session.date, [...(byDate.get(session.date) ?? []), session])
      }
    }
    return byDate
  }, [calendar.state])
  const entryByDate = useMemo(
    () =>
      new Map(
        (mine.state.status === 'ready' ? mine.state.data.entries : []).map((entry) => [
          entry.date,
          entry,
        ]),
      ),
    [mine.state],
  )

  const move = (target: string) => {
    const next = new URLSearchParams(params)
    next.set('month', target)
    setParams(next, { replace: true })
    setPicked(null)
  }
  const prevMonth = addDays(first, -1).slice(0, 7)
  const nextMonth = startOfNextMonth(first).slice(0, 7)
  const ready = calendar.state.status === 'ready'

  return (
    <section aria-labelledby="calendar-heading" className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 id="calendar-heading" className="font-bold">
          カレンダー
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="前の月"
            className="min-h-11 min-w-11 rounded border border-border"
            onClick={() => move(prevMonth)}
          >
            ‹
          </button>
          <span className="min-w-28 text-center font-bold" aria-live="polite">
            {formatYearMonth(first)}
          </span>
          <button
            type="button"
            aria-label="次の月"
            className="min-h-11 min-w-11 rounded border border-border"
            onClick={() => move(nextMonth)}
          >
            ›
          </button>
          <button
            type="button"
            className="ml-1 min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50"
            disabled={month === today.slice(0, 7) && selected === today}
            onClick={() => {
              setPicked(null)
              move(today.slice(0, 7))
            }}
          >
            今日
          </button>
        </div>
      </div>

      {calendar.state.status === 'error' && (
        <p className="text-danger">
          カレンダーを取得できませんでした。{' '}
          <button type="button" className="underline" onClick={calendar.reload}>
            再試行
          </button>
        </p>
      )}

      <div
        className={`grid grid-cols-[repeat(7,minmax(0,1fr))] border-l border-t ${FRAME} bg-surface dark:bg-[#202020] ${ready ? '' : 'opacity-60'}`}
      >
        {WEEKDAYS.map((day, index) => (
          <div
            key={day}
            className={`border-b border-r ${FRAME} py-1 text-center text-sm ${weekdayTone(index)}`}
          >
            {day}
          </div>
        ))}
        {dates.map((date) => (
          <CalendarCell
            key={date}
            date={date}
            today={today}
            inMonth={date.startsWith(month)}
            selected={date === selected}
            sessions={sessionsByDate.get(date) ?? []}
            entry={entryByDate.get(date)}
            onSelect={() => setPicked(date)}
          />
        ))}
      </div>

      <p className="text-xs text-muted md:hidden">
        日付の右の記号は、自分の入力(×△○◎。片方だけのときは「昼○」)。帯は、その日の卓(濃い色は、自分が参加する卓。先に並べる)。
      </p>

      <DayDetail
        date={selected}
        sessions={sessionsByDate.get(selected) ?? []}
        entry={entryByDate.get(selected)}
      />
    </section>
  )
}
