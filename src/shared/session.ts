// 回(セッション)の、純粋な計算(docs/03-data.md の4.7・8章)。画面とサーバーで共通。

import type { NotifyState } from './types'
import { jstHour, startOfHour, toJstDate } from './time'

/** 当日通知の既定の時刻(JST) */
export const DEFAULT_NOTIFY_HOUR = 11

const HALF_DAY_SECONDS = 12 * 60 * 60

/**
 * 当日通知の日時(`notify_at`)。
 * 1. 開始日の通知時刻を基準にする。
 * 2. 基準が開始時刻以降なら、開始時刻より前になるまで、12時間ずつ遡る。
 * 3. 確定した時点ですでに過去なら null(当日通知なし)。「通知しない」(`notifyHour = null`)も null。
 */
export function computeNotifyAt(
  startAt: number,
  notifyHour: number | null,
  now: number,
): number | null {
  if (notifyHour === null) return null
  let base = startOfHour(toJstDate(startAt), notifyHour)
  if (base === null) return null
  while (base >= startAt) base -= HALF_DAY_SECONDS
  return base <= now ? null : base
}

/** 変更のとき、通知時刻が省略されたら、今の `notify_at` の時(JST)を引き継ぐ。通知なしなら、通知なしのまま。 */
export function inheritNotifyHour(currentNotifyAt: number | null): number | null {
  return currentNotifyAt === null ? null : jstHour(currentNotifyAt)
}

export type NotifyColumns = {
  notifyAt: number | null
  notifiedAt: number | null
  notifyAttempts: number
}

/** 当日通知の状態(docs/03-data.md の4.7の表) */
export function notifyStateOf(columns: NotifyColumns): NotifyState {
  if (columns.notifyAt === null) return 'none'
  if (columns.notifiedAt !== null) return 'sent'
  if (columns.notifyAttempts >= 3) return 'failed'
  if (columns.notifyAttempts >= 1) return 'retrying'
  return 'pending'
}

/** `HH:mm`(00:00〜23:59)か。 */
export function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
}
