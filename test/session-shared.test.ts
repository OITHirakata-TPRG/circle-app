import { describe, expect, it } from 'vitest'
import {
  computeNotifyAt,
  inheritNotifyHour,
  isValidTime,
  notifyStateOf,
} from '../src/shared/session'
import { startAtFrom, toJstTime } from '../src/shared/time'

const at = (date: string, time: string) => startAtFrom(date, time)!
const NOW = at('2026-12-01', '10:00')

describe('当日通知の日時(docs/03-data.md の8章の表)', () => {
  it.each([
    ['2026-12-06', '21:00', 11, '2026-12-06 11:00'],
    ['2026-12-06', '09:00', 11, '2026-12-05 23:00'], // 11:00は開始以降 → 12時間遡る
    ['2026-12-06', '01:00', 11, '2026-12-05 23:00'], // 深夜開始。1回遡れば開始より前
    ['2026-12-06', '01:00', 22, '2026-12-05 22:00'], // 22:00 → 10:00 → 前日22:00
  ])('開始 %s %s、通知時刻 %i時 → %s', (date, time, hour, expected) => {
    const notifyAt = computeNotifyAt(at(date, time), hour, NOW)!
    const [d, t] = expected.split(' ') as [string, string]
    expect(notifyAt).toBe(at(d, t))
  })

  it('通知しない(null)は null。計算した結果が過去なら、null(当日通知なし)', () => {
    expect(computeNotifyAt(at('2026-12-06', '21:00'), null, NOW)).toBeNull()
    expect(computeNotifyAt(at('2026-12-01', '21:00'), 9, at('2026-12-01', '10:00'))).toBeNull()
    expect(computeNotifyAt(at('2026-12-01', '21:00'), 11, at('2026-12-01', '10:00'))).toBe(
      at('2026-12-01', '11:00'),
    )
  })

  it('変更で通知時刻を省略したら、今の時を引き継ぐ。通知なしは、通知なしのまま', () => {
    expect(toJstTime(at('2026-12-06', '11:00'))).toBe('11:00')
    expect(inheritNotifyHour(at('2026-12-06', '23:00'))).toBe(23)
    expect(inheritNotifyHour(null)).toBeNull()
  })
})

describe('当日通知の状態', () => {
  const base = { notifyAt: 100, notifiedAt: null, notifyAttempts: 0 }
  it('表のとおり', () => {
    expect(notifyStateOf({ ...base, notifyAt: null })).toBe('none')
    expect(notifyStateOf(base)).toBe('pending')
    expect(notifyStateOf({ ...base, notifyAttempts: 2 })).toBe('retrying')
    expect(notifyStateOf({ ...base, notifyAttempts: 3 })).toBe('failed')
    expect(notifyStateOf({ ...base, notifiedAt: 200, notifyAttempts: 1 })).toBe('sent')
  })
})

describe('時刻の形式', () => {
  it('00:00〜23:59', () => {
    expect(isValidTime('00:00')).toBe(true)
    expect(isValidTime('23:59')).toBe(true)
    expect(isValidTime('24:00')).toBe(false)
    expect(isValidTime('9:00')).toBe(false)
    expect(isValidTime('12:60')).toBe(false)
  })
})
