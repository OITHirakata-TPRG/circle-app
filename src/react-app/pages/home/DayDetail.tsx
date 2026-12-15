import { Link } from 'react-router'
import { holidayName } from '../../../shared/holiday'
import { formatMonthDayWeekday, toJstTime } from '../../../shared/time'
import type { CalendarSession, ScheduleEntry } from '../../../shared/types'
import { Avatar } from '../../components/Avatar'
import { PERIOD_LABEL } from '../../format'
import { PERIODS, statusMark } from './calendar-style'

/** 選んだ日の、1つの卓(時刻、卓名、メンバー、詳細へのリンク)。 */
function SessionItem({ session }: { session: CalendarSession }) {
  return (
    <li className="rounded border border-border p-2">
      <p className="flex flex-wrap items-center gap-x-2">
        <span>{toJstTime(session.startAt)}〜</span>
        <span className="break-all font-bold">{session.gameName}</span>
        {session.isParticipant && <span className="text-sm text-accent">あなたも参加</span>}
      </p>
      <p className="mt-1 text-sm text-muted">メンバー({session.members.length}人)</p>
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
  )
}

/**
 * カレンダーの下に出す、選んだ日の、全ての卓(PCもスマホも同じ内容。展開式ではない)。
 * 昼・夜ごとに、時刻順。自分の入力(○/×)も、見出しに出す。
 */
export function DayDetail({
  date,
  sessions,
  entry,
}: {
  date: string
  sessions: CalendarSession[]
  entry: ScheduleEntry | undefined
}) {
  return (
    <div className="space-y-2 rounded border border-border bg-surface p-3" aria-live="polite">
      <h3 className="font-bold">
        {formatMonthDayWeekday(date)}
        {holidayName(date) && (
          <span className="ml-2 text-sm text-red-700 dark:text-red-400">{holidayName(date)}</span>
        )}
      </h3>
      {PERIODS.map((period) => {
        const here = sessions.filter((s) => s.period === period)
        const mark = statusMark(entry, period)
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
                  <SessionItem key={session.id} session={session} />
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}
