import { z } from 'zod'

/** 過去の回の `limit`(既定5、最大100)。クエリ文字列は、文字列で届く */
export const listPastLimit = z.coerce.number().int().min(1).max(100).default(5)
