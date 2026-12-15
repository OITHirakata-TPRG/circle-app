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
import { symbolOf, type Symbol } from '../../../shared/schedule'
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

/**
 * 枠線(日ごとの枠)は、はっきりした灰色にして、日付と昼・夜の細い区切りと、見分けられるようにする。
 * 色は必ず指定する(指定がないと、文字色(土日の赤・青)が、枠線に移る)。
 */
const FRAME = 'border-neutral-500 dark:border-neutral-400'
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

/** 自分の入力の印(○/×)。未入力は、何も出さない。 */
function statusMark(entry: ScheduleEntry | undefined, period: Period): string {
  const status = entry ? (period === 'day' ? entry.dayStatus : entry.nightStatus) : null
  return status === 'ok' ? '○' : status === 'ng' ? '×' : ''
}

/** スマホの、自分の入力の記号(×△○◎)の色。状態ボタンと同じ色。 */
const SYMBOL_TONE: Record<Symbol, string> = {
  '×': 'text-red-700 dark:text-red-400',
  '△': 'text-yellow-700 dark:text-yellow-400',
  '○': 'text-green-700 dark:text-green-400',
  '◎': 'text-blue-700 dark:text-blue-400',
}

/** 印の色(状態ボタンと同じ。○は緑、×は赤)。色だけでなく、記号でも区別できる。 */
const MARK_TONE: Record<string, string> = {
  '○': 'font-bold text-green-700 dark:text-green-400',
  '×': 'font-bold text-red-700 dark:text-red-400',
}

/** スマホのセルの、自分の入力。両方入力済みなら記号1つ。片方だけなら、「昼○」のように。未入力は、何も出さない。 */
function MobileSymbol({ entry }: { entry: ScheduleEntry | undefined }) {
  if (!entry) return null
  const symbol = symbolOf(entry.dayStatus, entry.nightStatus)
  if (symbol) {
    return (
      <span
        className={`shrink-0 text-sm font-bold leading-5 md:hidden ${SYMBOL_TONE[symbol]}`}
        aria-label={`自分の入力 ${symbol}`}
      >
        {symbol}
      </span>
    )
  }
  const period: Period | null = entry.dayStatus ? 'day' : entry.nightStatus ? 'night' : null
  if (!period) return null
  const mark = statusMark(entry, period)
  return (
    <span
      className={`shrink-0 text-xs leading-5 md:hidden ${MARK_TONE[mark] ?? ''}`}
      aria-label={`自分の入力 ${PERIOD_LABEL[period]} ${mark}`}
    >
      {PERIOD_LABEL[period]}
      {mark}
    </span>
  )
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
  // 日付(セル)をタップしたときに、下に出す日。初めは、今日(その月にないときは、1日)
  const [picked, setPicked] = useState<string | null>(null)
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
        className={`grid grid-cols-[repeat(7,minmax(0,1fr))] border-l border-t ${FRAME} bg-surface ${ready ? '' : 'opacity-60'}`}
      >
        {WEEKDAYS.map((day, index) => (
          <div
            key={day}
            className={` ${index === 0 ? 'text-red-700 dark:text-red-400' : index === 6 ? 'text-blue-700 dark:text-blue-400' : ''} border-b border-r ${FRAME} py-1 text-center text-sm  `}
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
              className={`flex h-20 min-w-0 flex-col md:aspect-[4/3] md:h-auto overflow-hidden border-b border-r ${FRAME} p-0.5 md:p-1 ${inMonth ? '' : '[&>*]:opacity-40'} ${date === today ? 'bg-accent/10' : ''}`}
            >
              {/* PC: 日付と、昼・夜の2段(卓名と時刻)。スマホ: 日付と、昼・夜の印だけ(卓名は、狭くて入らない)。押すと、下に、その日の全部を表示する */}
              <button
                type="button"
                aria-label={`${formatMonthDayWeekday(date)}の予定を見る`}
                aria-pressed={date === selected}
                onClick={() => setPicked(date)}
                className={`flex min-h-0 w-full min-w-0 flex-1 flex-col text-left ${date === selected ? 'outline outline-accent' : ''}`}
              >
                <span className="flex items-start justify-between gap-0.5">
                  <span className={`text-sm ${dateTone(date, today)}`}>
                    {Number(date.slice(8))}
                  </span>
                  {/* スマホ: 自分の入力を、記号(×△○◎)で。片方だけ入力したときは、「昼○」のように出す。PCは、各段の端に出す */}
                  <MobileSymbol entry={entry} />
                </span>
                {/* スマホ: 昼夜を分けずに、その日の卓を、時刻順に並べる(PCと同じ形の、2件まで + 「+N」)。参加する卓は強調 */}
                <span className="min-h-0 flex-1 overflow-hidden text-[10px] leading-4 md:hidden">
                  {[...sessions]
                    // 自分が参加する卓を先に、そのあとは時刻順
                    .sort(
                      (x, y) =>
                        Number(y.isParticipant) - Number(x.isParticipant) || x.startAt - y.startAt,
                    )
                    .slice(0, 2)
                    .map((session) => (
                      <span
                        key={session.id}
                        className={`mb-px block truncate rounded px-0.5 ${session.isParticipant ? 'bg-accent font-bold text-on-accent' : 'bg-border'}`}
                      >
                        {session.gameName}
                      </span>
                    ))}
                  {sessions.length > 2 && (
                    <span className="block text-muted">+{sessions.length - 2}</span>
                  )}
                </span>
                {/* セルの縦横比は固定(4:3)。昼と夜の段は、残りの高さを、半分ずつ使う */}
                <span className="hidden min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-2 md:grid">
                  {PERIODS.map((period) => {
                    const here = sessions.filter((s) => s.period === period)
                    const mark = statusMark(entry, period)
                    return (
                      <span
                        key={period}
                        className="flex min-h-0 min-w-0 items-start gap-0.5 overflow-hidden py-0.5 md:border-t md:border-border/60 text-[10px] leading-4 md:gap-1 md:text-xs"
                      >
                        <span className="shrink-0 text-muted">{PERIOD_LABEL[period]}</span>
                        <span className="min-w-0 flex-1">
                          {/* 2件までは、そのまま。3件以上は、1件と「+N」(枠からはみ出さない) */}
                          {here.slice(0, here.length > 2 ? 1 : 2).map((session) => (
                            <span
                              key={session.id}
                              className={`block truncate rounded px-0.5 md:px-1 ${session.isParticipant ? 'bg-accent font-bold text-on-accent' : 'bg-border'}`}
                            >
                              {toJstTime(session.startAt)} {session.gameName}
                            </span>
                          ))}
                          {here.length > 2 && (
                            <span className="block text-muted">+{here.length - 1}</span>
                          )}
                        </span>
                        {mark && (
                          <span
                            className={`shrink-0 ${MARK_TONE[mark] ?? ''}`}
                            aria-label={`自分の入力 ${mark}`}
                          >
                            {mark}
                          </span>
                        )}
                      </span>
                    )
                  })}
                </span>
              </button>
            </div>
          )
        })}
      </div>

      <p className="text-xs text-muted md:hidden">
        日付の右の記号は、自分の入力(×△○◎。片方だけのときは「昼○」)。帯は、その日の卓(濃い色は、自分が参加する卓。先に並べる)。
      </p>

      {/* カレンダーの下に、選んだ日の、全ての卓(PCもスマホも同じ内容。展開式ではない) */}
      <div className="space-y-2 rounded border border-border bg-surface p-3" aria-live="polite">
        <h3 className="font-bold">{formatMonthDayWeekday(selected)}</h3>
        {PERIODS.map((period) => {
          const here = (sessionsByDate.get(selected) ?? []).filter((s) => s.period === period)
          const mark = statusMark(entryByDate.get(selected), period)
          return (
            <div key={period} className="space-y-1">
              <p className="text-sm text-muted">
                {PERIOD_LABEL[period]}
                {mark && `(自分: ${mark})`}
              </p>
              {here.length === 0 ? (
                <p className="text-muted">卓はありません</p>
              ) : (
                <ul className="space-y-2">
                  {here.map((session) => (
                    <li key={session.id} className="rounded border border-border p-2">
                      <p className="flex flex-wrap items-center gap-x-2">
                        <span>{toJstTime(session.startAt)}〜</span>
                        <span className="break-all font-bold">{session.gameName}</span>
                        {session.isParticipant && (
                          <span className="text-sm text-accent">あなたも参加</span>
                        )}
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        メンバー({session.members.length}人)
                      </p>
                      {session.members.length === 0 ? (
                        <p className="text-muted">いません</p>
                      ) : (
                        <ul className="flex flex-wrap gap-x-3 gap-y-1">
                          {session.members.map((member) => (
                            <li key={member.id} className="flex items-center gap-1">
                              <Avatar user={member} size={20} />
                              <span className="break-all">{member.displayName}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <Link
                        to={`/games/${session.gameId}`}
                        className="inline-flex min-h-11 items-center text-accent underline"
                      >
                        卓の詳細を開く
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
