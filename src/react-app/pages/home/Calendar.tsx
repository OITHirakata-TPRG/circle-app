import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  addDays,
  eachDate,
  endOfMonth,
  formatMonthDayWeekday,
  formatYearMonth,
  startOfNextMonth,
  toJstTime,
  todayJst,
  weekdayOf,
} from '../../../shared/time'
import type {
  CalendarSession,
  Period,
  ScheduleEntry,
  ScheduleResponse,
} from '../../../shared/types'
import { useApi } from '../../api/useApi'
import { Avatar } from '../../components/Avatar'
import { PERIOD_LABEL } from '../../format'

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const PERIODS: Period[] = ['day', 'night']
/** 日付の色。日曜は赤、土曜は青(今日は、太字にする)。 */
function dateTone(date: string, today: string): string {
  const day = weekdayOf(date)
  const color =
    day === 0
      ? 'text-red-700 dark:text-red-400'
      : day === 6
        ? 'text-blue-700 dark:text-blue-400'
        : date === today
          ? 'text-accent'
          : ''
  return `${color} ${date === today ? 'font-bold' : ''}`
}

/** 枠線(日ごとの枠)は黒にして、日付と昼・夜の細い区切りと、見分けられるようにする。 */
const FRAME = 'border-black-400 dark:border-neutral-300'
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

/** 自分の入力の印(○/×)。未入力は、何も出さない。 */
function statusMark(entry: ScheduleEntry | undefined, period: Period): string {
  const status = entry ? (period === 'day' ? entry.dayStatus : entry.nightStatus) : null
  return status === 'ok' ? '○' : status === 'ng' ? '×' : ''
}

/**
 * ホームのカレンダー(月単位。日曜始まり)。進行中の卓の、確定済みの回を、日ごとに、昼と夜の2段で表示する。
 * PC: 各日に、卓名と時刻。スマホ: 昼・夜の2つのマークだけ。日付をタップすると、下に、その日の一覧。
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
  // スマホで、日付をタップしたときに、下に出す日。初めは、今日(その月にないときは、1日)
  const [picked, setPicked] = useState<string | null>(null)
  // 回を押したときに、カレンダーの下に出す、軽い詳細
  const [openSessionId, setOpenSessionId] = useState<string | null>(null)
  const selected =
    picked && dates.includes(picked) && picked.startsWith(month)
      ? picked
      : today.startsWith(month)
        ? today
        : first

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

  const openSession =
    calendar.state.status === 'ready'
      ? (calendar.state.data.sessions.find((session) => session.id === openSessionId) ?? null)
      : null

  const move = (target: string) => {
    const next = new URLSearchParams(params)
    next.set('month', target)
    setParams(next, { replace: true })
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
        className={`grid grid-cols-7 border-l border-t ${FRAME} bg-surface ${ready ? '' : 'opacity-60'}`}
      >
        {WEEKDAYS.map((day, index) => (
          <div
            key={day}
            className={`border-b border-r ${FRAME} py-1 text-center text-sm ${index === 0 ? 'text-red-700 dark:text-red-400' : index === 6 ? 'text-blue-700 dark:text-blue-400' : ''}`}
          >
            {day}
          </div>
        ))}
        {dates.map((date) => {
          const inMonth = date.startsWith(month)
          const sessions = sessionsByDate.get(date) ?? []
          const entry = entryByDate.get(date)
          return (
            <div
              key={date}
              className={`border-b border-r ${FRAME} p-0 md:min-h-28 md:p-1 ${inMonth ? '' : '[&>*]:opacity-40'} ${date === today ? 'bg-accent/10' : ''}`}
            >
              {/* スマホ: 日付と、昼・夜の2つのマーク(回があれば塗る。自分が参加する回があれば、枠を太くする) */}
              <button
                type="button"
                aria-label={`${formatMonthDayWeekday(date)}の予定を見る`}
                aria-pressed={date === selected}
                onClick={() => setPicked(date)}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-0.5 md:hidden ${date === selected ? 'outline outline-2 -outline-offset-2 outline-accent' : ''}`}
              >
                <span className={dateTone(date, today)}>{Number(date.slice(8))}</span>
                <span className="flex gap-1">
                  {PERIODS.map((period) => {
                    const here = sessions.filter((s) => s.period === period)
                    const mineHere = here.some((s) => s.isParticipant)
                    return (
                      <span
                        key={period}
                        className={`inline-block h-3 w-3 rounded-full ${here.length > 0 ? 'bg-accent' : 'bg-border'} ${mineHere ? 'ring-2 ring-text' : ''}`}
                      />
                    )
                  })}
                </span>
              </button>

              {/* PC: 日付と、昼・夜の2段(卓名と時刻)。あふれたら「+N」 */}
              <div className="hidden md:block">
                <p className={`text-sm ${dateTone(date, today)}`}>{Number(date.slice(8))}</p>
                {/* 昼と夜の段は、同じ高さにそろえる(`auto-rows-fr`) */}
                <div className="grid auto-rows-fr">
                  {PERIODS.map((period) => {
                    const here = sessions.filter((s) => s.period === period)
                    const mark = statusMark(entry, period)
                    return (
                      <div
                        key={period}
                        className="flex min-h-12 items-start gap-1 border-t border-border/60 py-0.5 text-xs"
                      >
                        <span className="shrink-0 text-muted">{PERIOD_LABEL[period]}</span>
                        <ul className="min-w-0 flex-1 space-y-0.5">
                          {here.slice(0, 2).map((session) => (
                            <li key={session.id}>
                              <button
                                type="button"
                                aria-pressed={session.id === openSessionId}
                                onClick={() => setOpenSessionId(session.id)}
                                className={`block w-full truncate rounded px-1 text-left ${session.isParticipant ? 'bg-accent font-bold text-on-accent' : 'bg-border'} ${session.id === openSessionId ? 'outline outline-2 outline-offset-1 outline-text' : ''}`}
                              >
                                {toJstTime(session.startAt)} {session.gameName}
                              </button>
                            </li>
                          ))}
                          {here.length > 2 && <li className="text-muted">+{here.length - 2}</li>}
                        </ul>
                        {mark && (
                          <span className="shrink-0 text-muted" aria-label={`自分の入力 ${mark}`}>
                            {mark}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* スマホ: カレンダーの下に、選んだ日の一覧 */}
      <div className="rounded border border-border bg-surface p-3 md:hidden" aria-live="polite">
        <h3 className="font-bold">{formatMonthDayWeekday(selected)}</h3>
        {PERIODS.map((period) => {
          const here = (sessionsByDate.get(selected) ?? []).filter((s) => s.period === period)
          const mark = statusMark(entryByDate.get(selected), period)
          return (
            <div key={period} className="mt-1">
              <p className="text-sm text-muted">
                {PERIOD_LABEL[period]}
                {mark && `(自分: ${mark})`}
              </p>
              {here.length === 0 ? (
                <p className="text-muted">卓はありません</p>
              ) : (
                <ul className="space-y-1">
                  {here.map((session) => (
                    <li key={session.id}>
                      <button
                        type="button"
                        aria-pressed={session.id === openSessionId}
                        onClick={() => setOpenSessionId(session.id)}
                        className="flex min-h-11 w-full items-center gap-2 text-left underline"
                      >
                        <span>{toJstTime(session.startAt)}</span>
                        <span className={session.isParticipant ? 'font-bold' : ''}>
                          {session.gameName}
                        </span>
                        {session.isParticipant && <span className="text-sm text-accent">参加</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>

      {/* 回を押したときの、軽い詳細(ページは移動しない) */}
      {openSession && (
        <div
          className="space-y-1 rounded border border-border bg-surface p-3"
          role="region"
          aria-label="回の詳細"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 break-all font-bold">{openSession.gameName}</h3>
            <button
              type="button"
              aria-label="詳細を閉じる"
              className="-mt-2 -mr-2 min-h-11 min-w-11"
              onClick={() => setOpenSessionId(null)}
            >
              ✕
            </button>
          </div>
          <p>
            {formatMonthDayWeekday(openSession.date)} {PERIOD_LABEL[openSession.period]}{' '}
            {toJstTime(openSession.startAt)}〜
            {openSession.isParticipant && <span className="ml-2 text-accent">あなたも参加</span>}
          </p>
          <div>
            <p className="text-sm text-muted">メンバー({openSession.members.length}人)</p>
            {openSession.members.length === 0 ? (
              <p className="text-muted">いません</p>
            ) : (
              <ul className="flex flex-wrap gap-x-3 gap-y-1">
                {openSession.members.map((member) => (
                  <li key={member.id} className="flex items-center gap-1">
                    <Avatar user={member} size={20} />
                    <span className="break-all">{member.displayName}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link
            to={`/games/${openSession.gameId}`}
            className="inline-flex min-h-11 items-center text-accent underline"
          >
            卓の詳細を開く
          </Link>
        </div>
      )}
    </section>
  )
}
