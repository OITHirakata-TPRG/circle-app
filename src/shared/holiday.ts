// 日本の祝日(国民の祝日に関する法律)。外部の通信やデータを使わず、規則から計算する。
// 対象は、2020年〜2099年。範囲の外は、祝日なしとして扱う(春分・秋分の近似式が、1980〜2099年の範囲のため)。
// 日付の計算は、`time.ts` の関数だけを使う(docs/07-development.md)。

import { addDays, parseDate, weekdayOf } from './time'

export const HOLIDAY_FIRST_YEAR = 2020
export const HOLIDAY_LAST_YEAR = 2099

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`

/** その月の、第n月曜日の日付。 */
function nthMonday(year: number, month: number, n: number): string {
  const first = ymd(year, month, 1)
  const offset = (1 - weekdayOf(first) + 7) % 7
  return addDays(first, offset + 7 * (n - 1))
}

/** 春分の日・秋分の日(2020〜2099年の近似式)。 */
function equinoxDay(year: number, base: number): number {
  const k = year - 1980
  return Math.floor(base + 0.242194 * k - Math.floor(k / 4))
}

/** 振替休日・国民の休日を含まない、法律で決まっている祝日(日付 → 名前)。 */
function baseHolidays(year: number): Map<string, string> {
  const h = new Map<string, string>()
  const add = (date: string, name: string) => h.set(date, name)
  add(ymd(year, 1, 1), '元日')
  add(nthMonday(year, 1, 2), '成人の日')
  add(ymd(year, 2, 11), '建国記念の日')
  add(ymd(year, 2, 23), '天皇誕生日')
  add(ymd(year, 3, equinoxDay(year, 20.8431)), '春分の日')
  add(ymd(year, 4, 29), '昭和の日')
  add(ymd(year, 5, 3), '憲法記念日')
  add(ymd(year, 5, 4), 'みどりの日')
  add(ymd(year, 5, 5), 'こどもの日')
  add(nthMonday(year, 9, 3), '敬老の日')
  add(ymd(year, 9, equinoxDay(year, 23.2488)), '秋分の日')
  add(ymd(year, 11, 3), '文化の日')
  add(ymd(year, 11, 23), '勤労感謝の日')
  // 東京オリンピックのため、2020年・2021年だけ、日付が移った
  if (year === 2020) {
    add('2020-07-23', '海の日')
    add('2020-07-24', 'スポーツの日')
    add('2020-08-10', '山の日')
  } else if (year === 2021) {
    add('2021-07-22', '海の日')
    add('2021-07-23', 'スポーツの日')
    add('2021-08-08', '山の日')
  } else {
    add(nthMonday(year, 7, 3), '海の日')
    add(ymd(year, 8, 11), '山の日')
    add(nthMonday(year, 10, 2), 'スポーツの日')
  }
  return h
}

const cache = new Map<number, Map<string, string>>()

/** その年の祝日(日付 → 名前)。振替休日と、国民の休日を含む。 */
function holidaysOf(year: number): Map<string, string> {
  const cached = cache.get(year)
  if (cached) return cached
  const h = baseHolidays(year)
  // 振替休日: 日曜日の祝日は、次の、祝日でない日に移る
  for (const date of [...h.keys()]) {
    if (weekdayOf(date) !== 0) continue
    let next = addDays(date, 1)
    while (h.has(next)) next = addDays(next, 1)
    h.set(next, '振替休日')
  }
  // 国民の休日: 前日と翌日が、どちらも祝日の、日曜日でない日(例: 2026年9月22日)
  for (const date of [...h.keys()]) {
    const between = addDays(date, 1)
    if (!h.has(between) && h.has(addDays(between, 1)) && weekdayOf(between) !== 0) {
      h.set(between, '国民の休日')
    }
  }
  cache.set(year, h)
  return h
}

/** 祝日なら、その名前。祝日でなければ null。範囲(2020〜2099年)の外は、null。 */
export function holidayName(date: string): string | null {
  const parsed = parseDate(date)
  if (!parsed || parsed.year < HOLIDAY_FIRST_YEAR || parsed.year > HOLIDAY_LAST_YEAR) return null
  return holidaysOf(parsed.year).get(date) ?? null
}
