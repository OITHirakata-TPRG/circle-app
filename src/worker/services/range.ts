import { daysBetween, isValidDate } from '../../shared/time'
import { errors } from '../lib/errors'

/** 期間(`from`〜`to`)は、93日まで(docs/04-api.md の1.7) */
export const MAX_RANGE_DAYS = 93

export function assertRange(from: string, to: string): void {
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    throw errors.validation('期間の指定が正しくありません')
  }
  if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) throw errors.validation('期間は93日までです')
}
