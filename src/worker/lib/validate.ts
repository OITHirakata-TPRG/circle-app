import { zValidator } from '@hono/zod-validator'
import type { z } from 'zod'
import { errors } from './errors'

/** 入力は、zodで検証する。失敗は、`validation_error`(400)。未知のキーは、スキーマ側で `.strict()` にして拒否する。 */
export const validated = <T extends z.ZodType>(target: 'json' | 'query' | 'param', schema: T) =>
  zValidator(target, schema, (result) => {
    if (!result.success) throw errors.validation('入力内容を確認してください')
  })
