import { describe, expect, it } from 'vitest'
import {
  applyPatch,
  countFilledDays,
  dropLockedOk,
  groupLocks,
  isEmptyEntry,
  isSymbolSelectable,
  monthProgress,
  noteLength,
  statusesOf,
  symbolOf,
  SYMBOLS,
} from '../src/shared/schedule'
import { daysBetween, eachDate, endOfMonth, startOfNextMonth, weekdayOf } from '../src/shared/time'
import type { Lock, ScheduleEntry } from '../src/shared/types'

const entry = (date: string, patch: Partial<ScheduleEntry> = {}): ScheduleEntry => ({
  date,
  dayStatus: null,
  dayNote: null,
  nightStatus: null,
  nightNote: null,
  ...patch,
})
const lock = (date: string, period: 'day' | 'night'): Lock => ({
  date,
  period,
  gameId: 'g',
  gameName: '卓',
  sessionId: 's',
})

describe('記号と(昼, 夜)の変換(docs/06-internals.md 10.7)', () => {
  it.each([
    ['×', 'ng', 'ng'],
    ['△', 'ng', 'ok'],
    ['○', 'ok', 'ng'],
    ['◎', 'ok', 'ok'],
  ] as const)('%s = (昼%s, 夜%s)', (symbol, day, night) => {
    expect(statusesOf(symbol)).toEqual({ dayStatus: day, nightStatus: night })
    expect(symbolOf(day, night)).toBe(symbol)
  })

  it('昼夜のどちらかが未入力なら、記号では表さない', () => {
    expect(symbolOf('ok', null)).toBeNull()
    expect(symbolOf(null, 'ng')).toBeNull()
    expect(symbolOf(null, null)).toBeNull()
  })
})

describe('予定のロック(10.5)', () => {
  it('ロックを、日付ごとに昼夜へ分ける', () => {
    const grouped = groupLocks([
      lock('2026-12-12', 'day'),
      lock('2026-12-12', 'night'),
      lock('2026-12-13', 'night'),
    ])
    expect(grouped.get('2026-12-12')).toMatchObject({ day: [{}], night: [{}] })
    expect(grouped.get('2026-12-13')).toMatchObject({ day: [], night: [{}] })
  })

  it('昼にロックがあれば ○・◎ が、夜にロックがあれば △・◎ が選べない。両方なら ×だけ', () => {
    const selectable = (locked: { day: boolean; night: boolean }) =>
      SYMBOLS.filter((s) => isSymbolSelectable(s, locked))
    expect(selectable({ day: false, night: false })).toEqual(['×', '△', '○', '◎'])
    expect(selectable({ day: true, night: false })).toEqual(['×', '△'])
    expect(selectable({ day: false, night: true })).toEqual(['×', '○'])
    expect(selectable({ day: true, night: true })).toEqual(['×'])
  })

  it('サーバー: ロックされた枠を ok にする更新だけを無視する(ng・未入力・メモは通す)', () => {
    expect(
      dropLockedOk({ dayStatus: 'ok', nightStatus: 'ok' }, { day: true, night: false }),
    ).toEqual({
      patch: { nightStatus: 'ok' },
      ignored: ['day'],
    })
    expect(
      dropLockedOk(
        { dayStatus: 'ng', nightStatus: null, dayNote: 'x' },
        { day: true, night: true },
      ),
    ).toEqual({
      patch: { dayStatus: 'ng', nightStatus: null, dayNote: 'x' },
      ignored: [],
    })
    expect(
      dropLockedOk({ dayStatus: 'ok', nightStatus: 'ok' }, { day: true, night: true }).ignored,
    ).toEqual(['day', 'night'])
  })
})

describe('更新の適用', () => {
  it('キーがない項目は、そのまま。null は未入力に戻す', () => {
    const current = entry('2026-12-12', {
      dayStatus: 'ok',
      nightStatus: 'ng',
      nightNote: '仕事次第',
    })
    expect(applyPatch(current, '2026-12-12', { dayStatus: null })).toEqual({
      ...current,
      dayStatus: null,
    })
    expect(applyPatch(undefined, '2026-12-12', { nightNote: '21時以降なら' })).toMatchObject({
      dayStatus: null,
      nightNote: '21時以降なら',
    })
  })

  it('4項目がすべて空なら、空の行(削除の対象)', () => {
    expect(isEmptyEntry(entry('2026-12-12'))).toBe(true)
    expect(isEmptyEntry(entry('2026-12-12', { dayNote: 'メモだけ' }))).toBe(false)
    const current = entry('2026-12-12', { dayStatus: 'ok' })
    expect(isEmptyEntry(applyPatch(current, '2026-12-12', { dayStatus: null }))).toBe(true)
  })

  it('メモの長さは、コードポイントで数える(SQLiteの length と同じ)', () => {
    expect(noteLength('あ'.repeat(50))).toBe(50)
    expect(noteLength('😀'.repeat(50))).toBe(50)
    expect('😀'.repeat(50).length).toBe(100)
  })
})

describe('記入状況(docs/01-functional.md 4.7)', () => {
  const both = (date: string) => entry(date, { dayStatus: 'ok', nightStatus: 'ng' })

  it('昼と夜の両方が入力済みの日だけを数える', () => {
    const entries = [
      both('2026-12-12'),
      entry('2026-12-13', { dayStatus: 'ok' }), // 片方だけ → 数えない
      entry('2026-12-14', { dayNote: 'メモだけ' }), // メモだけ → 数えない
      both('2026-12-15'),
    ]
    expect(countFilledDays(entries, '2026-12-12', '2026-12-31')).toEqual({ filled: 2, total: 20 })
  })

  it('範囲の外の入力は、数えない', () => {
    expect(countFilledDays([both('2026-12-11')], '2026-12-12', '2026-12-31').filled).toBe(0)
  })

  it('今月は「今日から今月末」、来月は「1日から末日」', () => {
    const entries = [both('2026-12-12'), both('2027-01-01'), both('2027-01-31')]
    expect(monthProgress(entries, '2026-12-12')).toEqual({
      thisMonth: { filled: 1, total: 20 },
      nextMonth: { filled: 2, total: 31 },
    })
    // 月末の日付でも、今月は1日分
    expect(monthProgress([], '2026-12-31').thisMonth.total).toBe(1)
  })
})

describe('日付の補助', () => {
  it('月末・翌月1日・差・列挙・曜日', () => {
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29')
    expect(startOfNextMonth('2026-12-12')).toBe('2027-01-01')
    expect(daysBetween('2026-12-12', '2026-12-15')).toBe(3)
    expect(eachDate('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ])
    expect(eachDate('2026-12-12', '2026-12-11')).toEqual([])
    expect(weekdayOf('2026-12-12')).toBe(6)
  })
})
