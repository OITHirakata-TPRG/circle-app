// カレンダーの、見た目と並び順の共通部品(docs/02-ui.md の6.2)。

import { holidayName } from '../../../shared/holiday'
import { symbolOf, type Symbol } from '../../../shared/schedule'
import { weekdayOf } from '../../../shared/time'
import type { CalendarSession, Period, ScheduleEntry } from '../../../shared/types'

export const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
export const PERIODS: Period[] = ['day', 'night']
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * 枠線(日ごとの枠)は、はっきりした灰色にして、日付と昼・夜の細い区切りと、見分けられるようにする。
 * 色は必ず指定する(指定がないと、文字色(土日の赤・青)が、枠線に移る)。
 */
export const FRAME = 'border-frame'

const RED = 'text-red-700 dark:text-red-400'
const BLUE = 'text-blue-700 dark:text-blue-400'
const GREEN = 'text-green-700 dark:text-green-400'
const YELLOW = 'text-yellow-700 dark:text-yellow-400'

/** 曜日の色(0=日曜。日曜は赤、土曜は青)。 */
export function weekdayTone(day: number): string {
  return day === 0 ? RED : day === 6 ? BLUE : ''
}

/** 日付の色。日曜と祝日は赤、土曜は青。今日は太字(平日の今日は、アクセントの色)。 */
export function dateTone(date: string, today: string): string {
  const isToday = date === today
  const color =
    (holidayName(date) ? RED : weekdayTone(weekdayOf(date))) || (isToday ? 'text-accent' : '')
  return `${color} ${isToday ? 'font-bold' : ''}`
}

/** 自分の入力の印(○/×)。未入力は、空文字。 */
export function statusMark(entry: ScheduleEntry | undefined, period: Period): string {
  const status = entry ? (period === 'day' ? entry.dayStatus : entry.nightStatus) : null
  return status === 'ok' ? '○' : status === 'ng' ? '×' : ''
}

/** 印(○/×)の色。色だけでなく、記号でも区別できる。 */
export const MARK_TONE: Record<string, string> = {
  '○': `font-bold ${GREEN}`,
  '×': `font-bold ${RED}`,
}

/** 記号(×△○◎)の色。状態ボタンと同じ色。 */
export const SYMBOL_TONE: Record<Symbol, string> = {
  '×': RED,
  '△': YELLOW,
  '○': GREEN,
  '◎': BLUE,
}

/** 両方入力済みなら記号。そうでなければ null。 */
export function symbolOfEntry(entry: ScheduleEntry | undefined): Symbol | null {
  return entry ? symbolOf(entry.dayStatus, entry.nightStatus) : null
}

/** 自分が参加する卓を先に、そのあとは時刻順(セルの表示用)。元の配列は変えない。 */
export function sortMineFirst(sessions: CalendarSession[]): CalendarSession[] {
  return [...sessions].sort(
    (a, b) => Number(b.isParticipant) - Number(a.isParticipant) || a.startAt - b.startAt,
  )
}

/**
 * セルに入る件数を超えるときは、1件と「+N」にする(枠からはみ出さない)。
 * @param max 「+N」を出さずに、そのまま並べられる最大の件数
 */
export function collapse<T>(list: T[], max: number): { shown: T[]; rest: number } {
  if (list.length <= max) return { shown: list, rest: 0 }
  const shown = list.slice(0, Math.max(1, max - 1))
  return { shown, rest: list.length - shown.length }
}

/** 卓の帯。自分が参加する卓は強調する。 */
export function sessionTone(session: CalendarSession): string {
  return session.isParticipant ? 'bg-accent font-bold text-on-accent' : 'bg-border'
}
