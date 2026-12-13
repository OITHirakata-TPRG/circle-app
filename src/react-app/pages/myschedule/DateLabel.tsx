import { formatMonthDayWeekday } from '../../../shared/time'

/** 日付の表記(`12月6日(土)`)。中央にそろえる。今日には、アクセントの印を付ける。 */
export function DateLabel({ date, isToday }: { date: string; isToday: boolean }) {
  return (
    <span className="w-[6.5rem] flex flex-col items-center text-center">
      <span className={isToday ? 'font-bold' : undefined}>{formatMonthDayWeekday(date)}</span>
      {isToday && <span className="text-sm font-bold text-accent">今日</span>}
    </span>
  )
}
