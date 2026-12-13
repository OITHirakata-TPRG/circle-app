// 管理(docs/04-api.md の7章)。`/api/circle/*` の全体に、管理者のミドルウェアをかける。

import { Hono } from 'hono'
import { z } from 'zod'
import { validated } from '../lib/validate'
import { requireAdmin, requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import type { AppEnv } from '../middleware/context'
import { limitByUser, limitDiscord } from '../middleware/rate-limit'
import { resendNotify } from '../services/notify'
import { manualSync } from '../services/sync'

const syncInput = z.object({ dryRun: z.boolean().optional() }).strict()

export const circleRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser, requireAdmin, limitByUser)

  // 7.2: メンバー・ロールの同期(削除は行わない)。ドライランは、何も変更せず、変更の内容だけを返す
  .post('/sync', limitDiscord, validated('json', syncInput), async (c) => {
    const { dryRun = false } = c.req.valid('json')
    const user = c.get('user')
    const result = await manualSync(c.get('deps'), { id: user.id, name: user.displayName }, dryRun)
    return c.json({
      dryRun: result.dryRun,
      counts: result.counts,
      left: result.left,
      returned: result.returned,
      created: result.created,
    })
  })

  // 7.5: 当日通知の手動の再送(通知日時や試行回数の上限は、無視する)
  .post(
    '/sessions/:sid/notify',
    limitDiscord,
    validated('param', z.object({ sid: z.string().min(1).max(64) })),
    async (c) => {
      await resendNotify(c.get('deps'), c.get('user'), c.req.valid('param').sid)
      return c.json({ ok: true })
    },
  )
