// `/add` の日付の決め方(docs/05-bots.md の3.3)。純粋な関数。

import { endOfNextMonth, isValidDate, parseDate } from '../../../shared/time'

export type AddDateResult = { date: string } | { error: 'invalid' | 'out_of_range' }

const pad = (value: number, length = 2) => String(value).padStart(length, '0')
const format = (year: number, month: number, day: number) =>
  `${pad(year, 4)}-${pad(month)}-${pad(day)}`

/**
 * @param today 今日(JST)の `YYYY-MM-DD`
 * @param day 日(1〜31)
 * @param month 月(1〜12)。省略したら、今月
 *
 * 今日より前になるときは、`month` を指定していれば来年、省略していれば来月の同じ日にする。
 */
export function resolveAddDate(today: string, day: number, month?: number): AddDateResult {
  const now = parseDate(today)
  if (!now) return { error: 'invalid' }

  let date = format(now.year, month ?? now.month, day)
  if (!isValidDate(date)) return { error: 'invalid' }
  if (date < today) {
    date =
      month !== undefined
        ? format(now.year + 1, month, day)
        : now.month === 12
          ? format(now.year + 1, 1, day)
          : format(now.year, now.month + 1, day)
    if (!isValidDate(date)) return { error: 'invalid' }
  }
  return date > endOfNextMonth(today) ? { error: 'out_of_range' } : { date }
}
