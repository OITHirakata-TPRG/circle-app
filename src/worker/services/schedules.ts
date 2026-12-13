// 個人の予定(docs/04-api.md の4章)。対象のユーザーは、リクエストではなく、セッションから取る。

import { applyPatch, dropLockedOk, groupLocks, isEmptyEntry } from '../../shared/schedule'
import { endOfNextMonth, isValidDate, todayJst } from '../../shared/time'
import type { ScheduleResponse, SchedulePatch, SchedulePatchResponse } from '../../shared/types'
import { deleteEntry, findEntry, listEntries, listLocks, saveEntry } from '../db/schedules'
import { errors } from '../lib/errors'
import type { Deps } from './deps'
import { assertRange } from './range'
import type { DbUser } from './sync-plan'

/** 入力できる日付は、今日〜翌月末(JST)。過去は不可。 */
export function assertInputDate(date: string, now: number): void {
  const today = todayJst(now)
  if (!isValidDate(date)) throw errors.validation('日付の形式が正しくありません')
  if (date < today || date > endOfNextMonth(today)) throw errors.outOfRange()
}

/** `GET /api/me/schedule`: 期間内の自分の予定と、ロック(予定のロール)。 */
export async function getMySchedule(
  deps: Deps,
  user: Pick<DbUser, 'id'>,
  from: string,
  to: string,
): Promise<ScheduleResponse> {
  assertRange(from, to)
  const [entries, locks] = await Promise.all([
    listEntries(deps.db, user.id, from, to),
    listLocks(deps.db, user.id, from, to),
  ])
  return { entries, locks }
}

/**
 * `PATCH /api/me/schedule/:date`: 変更する項目だけを送る(`null` は、未入力に戻す)。
 * - 予定のある枠(ロック)を `ok` にする更新は、無視して、`ignored` に入れる(保存済みの値は、書き換えない)。
 * - 4項目がすべて空になったら、行を削除する(`entry` は `null`)。
 */
export async function patchMySchedule(
  deps: Deps,
  user: Pick<DbUser, 'id'>,
  date: string,
  patch: SchedulePatch,
): Promise<SchedulePatchResponse> {
  assertInputDate(date, deps.now)

  const [current, locks] = await Promise.all([
    findEntry(deps.db, user.id, date),
    listLocks(deps.db, user.id, date, date),
  ])
  const slots = groupLocks(locks).get(date)
  const { patch: allowed, ignored } = dropLockedOk(patch, {
    day: (slots?.day.length ?? 0) > 0,
    night: (slots?.night.length ?? 0) > 0,
  })

  const next = applyPatch(current, date, allowed)
  if (isEmptyEntry(next)) {
    if (current) await deleteEntry(deps.db, user.id, date)
    return { entry: null, ignored }
  }
  await saveEntry(deps.db, user.id, next)
  return { entry: next, ignored }
}
