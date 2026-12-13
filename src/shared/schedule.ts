// 個人の予定の、純粋な関数(docs/06-internals.md の10.5・10.7、docs/01-functional.md の4章)。画面とサーバーで共通。

import { eachDate, endOfMonth, startOfNextMonth } from './time'
import type { Lock, Period, ScheduleEntry, SchedulePatch, Status } from './types'

/** 予定のメモの上限(文字数。SQLiteの `length()` と同じく、コードポイントで数える) */
export const NOTE_MAX_LENGTH = 50

export function noteLength(note: string): number {
  return [...note].length
}

// ---- 記号(×△○◎)と、(昼, 夜)の変換 ----

export type Symbol = '×' | '△' | '○' | '◎'
export const SYMBOLS: readonly Symbol[] = ['×', '△', '○', '◎']

const SYMBOL_STATUSES: Record<Symbol, { day: 'ok' | 'ng'; night: 'ok' | 'ng' }> = {
  '×': { day: 'ng', night: 'ng' },
  '△': { day: 'ng', night: 'ok' },
  '○': { day: 'ok', night: 'ng' },
  '◎': { day: 'ok', night: 'ok' },
}

/** 記号から、昼夜の状態を求める。 */
export function statusesOf(symbol: Symbol): { dayStatus: 'ok' | 'ng'; nightStatus: 'ok' | 'ng' } {
  const { day, night } = SYMBOL_STATUSES[symbol]
  return { dayStatus: day, nightStatus: night }
}

/** 昼夜の状態から、記号を求める。どちらかが未入力(`null`)なら、記号では表せないので `null`。 */
export function symbolOf(dayStatus: Status, nightStatus: Status): Symbol | null {
  if (dayStatus === null || nightStatus === null) return null
  return (
    SYMBOLS.find(
      (s) => SYMBOL_STATUSES[s].day === dayStatus && SYMBOL_STATUSES[s].night === nightStatus,
    ) ?? null
  )
}

// ---- 予定のロック ----

export type LockedSlots = { day: Lock[]; night: Lock[] }

/** ロックを、日付ごとに、昼と夜に分ける。 */
export function groupLocks(locks: Lock[]): Map<string, LockedSlots> {
  const byDate = new Map<string, LockedSlots>()
  for (const lock of locks) {
    const slots = byDate.get(lock.date) ?? { day: [], night: [] }
    slots[lock.period].push(lock)
    byDate.set(lock.date, slots)
  }
  return byDate
}

/** ロックされた枠に、`ok` を含む記号(○、◎、△)は選べない。昼夜の両方がロックなら、×だけが選べる。 */
export function isSymbolSelectable(
  symbol: Symbol,
  locked: { day: boolean; night: boolean },
): boolean {
  const { day, night } = SYMBOL_STATUSES[symbol]
  return !((locked.day && day === 'ok') || (locked.night && night === 'ok'))
}

/**
 * サーバー側のロールの適用(10.5): ロックされた枠を `ok` にする更新を、取り除く。
 * 取り除いた枠は `ignored` に入れる。保存済みの値は、書き換えない(ここでは、更新の内容だけを扱う)。
 */
export function dropLockedOk(
  patch: SchedulePatch,
  locked: { day: boolean; night: boolean },
): { patch: SchedulePatch; ignored: Period[] } {
  const next: SchedulePatch = { ...patch }
  const ignored: Period[] = []
  if (locked.day && next.dayStatus === 'ok') {
    delete next.dayStatus
    ignored.push('day')
  }
  if (locked.night && next.nightStatus === 'ok') {
    delete next.nightStatus
    ignored.push('night')
  }
  return { patch: next, ignored }
}

// ---- 更新の適用 ----

export const EMPTY_ENTRY = {
  dayStatus: null,
  dayNote: null,
  nightStatus: null,
  nightNote: null,
} as const

/** 既存の行(なければ空)に、更新を重ねる。キーがない項目は、そのまま。`null` は、未入力に戻す。 */
export function applyPatch(
  current: ScheduleEntry | undefined,
  date: string,
  patch: SchedulePatch,
): ScheduleEntry {
  return { ...EMPTY_ENTRY, ...current, ...patch, date }
}

/** 4項目がすべて空なら、行を持てない(削除として扱う)。 */
export function isEmptyEntry(entry: ScheduleEntry): boolean {
  return (
    entry.dayStatus === null &&
    entry.dayNote === null &&
    entry.nightStatus === null &&
    entry.nightNote === null
  )
}

// ---- 記入状況 ----

export type Progress = { filled: number; total: number }

/** 昼と夜の両方が入力済みの日数。どちらかが未入力の日は、数えない。 */
export function countFilledDays(entries: ScheduleEntry[], from: string, to: string): Progress {
  const filled = new Set(
    entries.filter((e) => e.dayStatus !== null && e.nightStatus !== null).map((e) => e.date),
  )
  const dates = eachDate(from, to)
  return { filled: dates.filter((date) => filled.has(date)).length, total: dates.length }
}

/** ホームの記入状況: 今日から今月末までと、来月分(1日〜末日)。 */
export function monthProgress(
  entries: ScheduleEntry[],
  today: string,
): { thisMonth: Progress; nextMonth: Progress } {
  const nextStart = startOfNextMonth(today)
  return {
    thisMonth: countFilledDays(entries, today, endOfMonth(today)),
    nextMonth: countFilledDays(entries, nextStart, endOfMonth(nextStart)),
  }
}

/** 入力できる期間(今日〜翌月末)の、すべての日付。 */
export function inputDates(today: string, lastDate: string): string[] {
  return eachDate(today, lastDate)
}
