// 予定の入力のスキーマ(自分の予定 `/api/me/schedule` と、管理者による他人の予定で、共用する)。

import { z } from 'zod'
import { NOTE_MAX_LENGTH, noteLength } from '../../shared/schedule'
import { isValidDate } from '../../shared/time'

export const date = z.string().refine(isValidDate)
const status = z.enum(['ok', 'ng']).nullable()
// メモ: 前後の空白を除き、空文字は null。50文字まで(SQLiteの length と同じく、コードポイントで数える)
const note = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => noteLength(value) <= NOTE_MAX_LENGTH)
  .transform((value) => (value === '' ? null : value))
  .nullable()

export const scheduleQuery = z.object({ from: date, to: date }).strict()
export const schedulePatch = z
  .object({
    dayStatus: status.optional(),
    dayNote: note.optional(),
    nightStatus: status.optional(),
    nightNote: note.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0)
