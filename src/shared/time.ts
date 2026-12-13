// 日時は、すべてこのファイルのJST用の関数で扱う(docs/06-internals.md の11章)。
// 日本は夏時間がないので、UTC+9の固定でよい。`getHours()` など、実行環境のタイムゾーンに依存するメソッドは使わない。

export const JST_OFFSET_SECONDS = 9 * 60 * 60
export const SECONDS_PER_DAY = 24 * 60 * 60

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

function formatDate(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

/** `YYYY-MM-DD` を、(年, 月, 日)に分ける。実在しない日付は null。 */
export function parseDate(date: string): { year: number; month: number; day: number } | null {
  const match = DATE_PATTERN.exec(date)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

export function isValidDate(date: string): boolean {
  return parseDate(date) !== null
}

/** UNIX秒(UTC)を、JSTの日付 `YYYY-MM-DD` にする。 */
export function toJstDate(unixSeconds: number): string {
  const shifted = new Date((unixSeconds + JST_OFFSET_SECONDS) * 1000)
  return formatDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate())
}

/** 今日(JST)の日付。 */
export function todayJst(nowSeconds: number): string {
  return toJstDate(nowSeconds)
}

/** UNIX秒(UTC)を、JSTの `HH:mm` にする。 */
export function toJstTime(unixSeconds: number): string {
  const shifted = new Date((unixSeconds + JST_OFFSET_SECONDS) * 1000)
  return `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`
}

/** JSTの日付と `HH:mm` から、開始時刻(UNIX秒、UTC)を作る。形式が不正なら null。 */
export function startAtFrom(date: string, time: string): number | null {
  const parsed = parseDate(date)
  const match = TIME_PATTERN.exec(time)
  if (!parsed || !match) return null
  const utcMillis = Date.UTC(
    parsed.year,
    parsed.month - 1,
    parsed.day,
    Number(match[1]),
    Number(match[2]),
  )
  return utcMillis / 1000 - JST_OFFSET_SECONDS
}

/** 昼夜の判定。開始(JST)が 0:00〜18:59 なら昼、19:00〜23:59 なら夜。 */
export function periodOf(startAtSeconds: number): 'day' | 'night' {
  const shifted = new Date((startAtSeconds + JST_OFFSET_SECONDS) * 1000)
  return shifted.getUTCHours() < 19 ? 'day' : 'night'
}

/** 日付に、日数を足す(負の数も可)。 */
export function addDays(date: string, days: number): string {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  const moved = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days))
  return formatDate(moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate())
}

/** 日付の1か月前。月末は、前の月の末日に丸める(例: 3/31 → 2/28)。 */
export function oneMonthBefore(date: string): string {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  const lastDay = new Date(Date.UTC(parsed.year, parsed.month - 1, 0)).getUTCDate()
  const prev = new Date(Date.UTC(parsed.year, parsed.month - 2, Math.min(parsed.day, lastDay)))
  return formatDate(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate())
}

/** 翌月末の日付。予定を入力できる期間の終わり。 */
export function endOfNextMonth(date: string): string {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  const last = new Date(Date.UTC(parsed.year, parsed.month + 1, 0))
  return formatDate(last.getUTCFullYear(), last.getUTCMonth() + 1, last.getUTCDate())
}

/** `M月D日(曜)` の形。 */
export function formatMonthDayWeekday(date: string): string {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  const weekday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay()
  return `${parsed.month}月${parsed.day}日(${WEEKDAYS[weekday]})`
}

/** 2つの日付の差(日数)。`to` が後なら、正の数。 */
export function daysBetween(from: string, to: string): number {
  const a = parseDate(from)
  const b = parseDate(to)
  if (!a || !b) throw new Error(`invalid date: ${from} / ${to}`)
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  )
}

/** その月の末日。 */
export function endOfMonth(date: string): string {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  const last = new Date(Date.UTC(parsed.year, parsed.month, 0))
  return formatDate(last.getUTCFullYear(), last.getUTCMonth() + 1, last.getUTCDate())
}

/** 翌月の1日。 */
export function startOfNextMonth(date: string): string {
  return addDays(endOfMonth(date), 1)
}

/** `from` から `to` までの、すべての日付(両端を含む)。 */
export function eachDate(from: string, to: string): string[] {
  const count = daysBetween(from, to) + 1
  return count > 0 ? Array.from({ length: count }, (_, i) => addDays(from, i)) : []
}

/** 曜日(0 = 日曜 〜 6 = 土曜)。 */
export function weekdayOf(date: string): number {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay()
}

/** `12/6(土)` の形。 */
export function formatSlashDate(date: string): string {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  return `${parsed.month}/${parsed.day}(${WEEKDAYS[weekdayOf(date)]})`
}

/** `2026年12月` の形(月の見出し)。 */
export function formatYearMonth(date: string): string {
  const parsed = parseDate(date)
  if (!parsed) throw new Error(`invalid date: ${date}`)
  return `${parsed.year}年${parsed.month}月`
}

/** その日の `HH:mm`(JST)に、時だけ指定した時刻(UNIX秒)。`hour` は 0〜23。 */
export function startOfHour(date: string, hour: number): number | null {
  return startAtFrom(date, `${String(hour).padStart(2, '0')}:00`)
}

/** UNIX秒の、JSTの時(0〜23)。 */
export function jstHour(unixSeconds: number): number {
  return Math.floor(
    ((((unixSeconds + JST_OFFSET_SECONDS) % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY) /
      3600,
  )
}
