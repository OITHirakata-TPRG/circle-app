import { describe, expect, it } from 'vitest'
import {
  addDays,
  endOfNextMonth,
  formatMonthDayWeekday,
  isValidDate,
  oneMonthBefore,
  periodOf,
  startAtFrom,
  toJstDate,
  toJstTime,
} from '../src/shared/time'

// 2026-12-12 00:00 JST = 2026-12-11 15:00 UTC
const JST_MIDNIGHT = Date.UTC(2026, 11, 11, 15, 0, 0) / 1000

describe('JST', () => {
  it('UTCの日付をまたぐ時刻を、JSTの日付にする', () => {
    expect(toJstDate(JST_MIDNIGHT)).toBe('2026-12-12')
    expect(toJstDate(JST_MIDNIGHT - 1)).toBe('2026-12-11')
    expect(toJstTime(JST_MIDNIGHT + 21 * 3600)).toBe('21:00')
  })

  it('日付と時刻から、開始時刻を作る', () => {
    expect(startAtFrom('2026-12-12', '00:00')).toBe(JST_MIDNIGHT)
    expect(startAtFrom('2026-12-12', '24:00')).toBeNull()
    expect(startAtFrom('2026-02-30', '10:00')).toBeNull()
  })

  it.each([
    ['00:00', 'day'],
    ['18:59', 'day'],
    ['19:00', 'night'],
    ['23:59', 'night'],
  ])('昼夜の判定: %s は %s', (time, expected) => {
    expect(periodOf(startAtFrom('2026-12-12', time)!)).toBe(expected)
  })

  it('日付の計算', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(oneMonthBefore('2026-03-31')).toBe('2026-02-28')
    expect(oneMonthBefore('2026-01-15')).toBe('2025-12-15')
    expect(endOfNextMonth('2026-12-12')).toBe('2027-01-31')
    expect(endOfNextMonth('2026-01-31')).toBe('2026-02-28')
  })

  it('日付の検証と整形', () => {
    expect(isValidDate('2028-02-29')).toBe(true)
    expect(isValidDate('2027-02-29')).toBe(false)
    expect(formatMonthDayWeekday('2026-12-12')).toBe('12月12日(土)')
  })
})

import { formatSlashDate, formatYearMonth } from '../src/shared/time'

describe('日付の整形(画面用)', () => {
  it('12/6(土) と 2026年12月', () => {
    expect(formatSlashDate('2026-12-12')).toBe('12/12(土)')
    expect(formatYearMonth('2026-12-12')).toBe('2026年12月')
  })
})
