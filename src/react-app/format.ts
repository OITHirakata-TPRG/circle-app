import { formatMonthDayWeekday, toJstDate, toJstTime } from '../shared/time'
import type { Period } from '../shared/types'

export const PERIOD_LABEL: Record<Period, string> = { day: '昼', night: '夜' }

/** `12月6日(土) 21:00(夜)`。すべてJST。 */
export function formatSession(startAt: number, period: Period): string {
  return `${formatMonthDayWeekday(toJstDate(startAt))} ${toJstTime(startAt)}(${PERIOD_LABEL[period]})`
}
