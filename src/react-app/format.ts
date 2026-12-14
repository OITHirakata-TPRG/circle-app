import { formatMonthDayWeekday, toJstDate, toJstTime } from '../shared/time'
import type { Period } from '../shared/types'

/** `12月6日(土) 21:00`。すべてJST。 */
export function formatDateTime(unixSeconds: number): string {
  return `${formatMonthDayWeekday(toJstDate(unixSeconds))} ${toJstTime(unixSeconds)}`
}

/** 昼なら13:00、夜なら21:00が、開始時刻の初期値(docs/01-functional.md の6.2) */
export const DEFAULT_TIME: Record<Period, string> = { day: '13:00', night: '21:00' }

export const PERIOD_LABEL: Record<Period, string> = { day: '昼', night: '夜' }

/** `12月6日(土) 21:00(夜)`。すべてJST。 */
export function formatSession(startAt: number, period: Period): string {
  return `${formatMonthDayWeekday(toJstDate(startAt))} ${toJstTime(startAt)}(${PERIOD_LABEL[period]})`
}
