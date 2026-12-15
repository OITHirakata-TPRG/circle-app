import { formatMonthDayWeekday, toJstTime } from '../../../shared/time'
import type { CalendarSession, ScheduleEntry } from '../../../shared/types'
import { PERIOD_LABEL } from '../../format'
import {
  collapse,
  dateTone,
  FRAME,
  MARK_TONE,
  PERIODS,
  SYMBOL_TONE,
  sessionTone,
  sortMineFirst,
  statusMark,
  symbolOfEntry,
} from './calendar-style'

type Props = {
  date: string
  today: string
  /** 表示中の月の日か(前後の月の日は、薄くする) */
  inMonth: boolean
  selected: boolean
  sessions: CalendarSession[]
  entry: ScheduleEntry | undefined
  onSelect: () => void
}

/** スマホの、自分の入力。両方入力済みなら記号1つ。片方だけなら、「昼○」のように。未入力は、何も出さない。 */
function MobileInput({ entry }: { entry: ScheduleEntry | undefined }) {
  const symbol = symbolOfEntry(entry)
  if (symbol) {
    return (
      <span
        className={`shrink-0 text-sm font-bold leading-5 ${SYMBOL_TONE[symbol]}`}
        aria-label={`自分の入力 ${symbol}`}
      >
        {symbol}
      </span>
    )
  }
  const period = PERIODS.find((p) => statusMark(entry, p) !== '')
  if (!period) return null
  const mark = statusMark(entry, period)
  return (
    <span
      className={`shrink-0 text-xs leading-5 ${MARK_TONE[mark]}`}
      aria-label={`自分の入力 ${PERIOD_LABEL[period]} ${mark}`}
    >
      {PERIOD_LABEL[period]}
      {mark}
    </span>
  )
}

/** スマホ: 昼夜を分けずに、その日の卓を並べる(卓名だけ。1件と「+N」)。 */
function MobileSessions({ sessions }: { sessions: CalendarSession[] }) {
  const { shown, rest } = collapse(sessions, 1)
  return (
    <span className="min-h-0 flex-1 overflow-hidden text-[10px] leading-4 md:hidden">
      {shown.map((session) => (
        <span
          key={session.id}
          className={`mb-px block truncate rounded px-0.5 ${sessionTone(session)}`}
        >
          {session.gameName}
        </span>
      ))}
      {rest > 0 && <span className="block text-muted">+{rest}</span>}
    </span>
  )
}

/** PC: 昼・夜の2段(卓名と時刻)。残りの高さを、半分ずつ使う。 */
function DesktopPeriods({
  sessions,
  entry,
}: {
  sessions: CalendarSession[]
  entry: ScheduleEntry | undefined
}) {
  return (
    <span className="hidden min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-2 md:grid">
      {PERIODS.map((period) => {
        const { shown, rest } = collapse(
          sessions.filter((s) => s.period === period),
          2,
        )
        const mark = statusMark(entry, period)
        return (
          <span
            key={period}
            className="flex min-h-0 min-w-0 items-start gap-1 overflow-hidden border-t border-border/60 py-0.5 text-xs leading-4"
          >
            <span className="shrink-0 text-muted">{PERIOD_LABEL[period]}</span>
            <span className="min-w-0 flex-1">
              {shown.map((session) => (
                <span
                  key={session.id}
                  className={`block truncate rounded px-1 ${sessionTone(session)}`}
                >
                  {toJstTime(session.startAt)} {session.gameName}
                </span>
              ))}
              {rest > 0 && <span className="block text-muted">+{rest}</span>}
            </span>
            {mark && (
              <span className={`shrink-0 ${MARK_TONE[mark]}`} aria-label={`自分の入力 ${mark}`}>
                {mark}
              </span>
            )}
          </span>
        )
      })}
    </span>
  )
}

/**
 * カレンダーの1日のセル。縦横比と、7等分の幅は、中身によらず固定(スマホは 4:5、PCは 4:3)。
 * 自分が参加する卓は、先に並べて、強調する。押すと、下に、その日の全部を表示する。
 */
export function CalendarCell({ date, today, inMonth, selected, sessions, entry, onSelect }: Props) {
  const ordered = sortMineFirst(sessions)
  return (
    <div
      className={`flex aspect-[4/5] min-w-0 flex-col overflow-hidden border-b border-r md:aspect-[4/3] ${FRAME} p-0.5 md:p-1 ${inMonth ? '' : '[&>*]:opacity-40'} ${date === today ? 'bg-accent/10' : ''}`}
    >
      <button
        type="button"
        aria-label={`${formatMonthDayWeekday(date)}の予定を見る`}
        aria-pressed={selected}
        onClick={onSelect}
        className={`flex min-h-0 w-full min-w-0 flex-1 flex-col text-left ${selected ? 'outline outline-accent' : ''}`}
      >
        <span className="flex items-start justify-between gap-0.5">
          <span className={`text-sm ${dateTone(date, today)}`}>{Number(date.slice(8))}</span>
          {/* スマホだけ。PCは、各段の端に出す */}
          <span className="md:hidden">
            <MobileInput entry={entry} />
          </span>
        </span>
        <MobileSessions sessions={ordered} />
        <DesktopPeriods sessions={ordered} entry={entry} />
      </button>
    </div>
  )
}
