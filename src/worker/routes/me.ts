import { Hono } from 'hono'
import { z } from 'zod'
import type { MeResponse } from '../../shared/types'
import { validated } from '../lib/validate'
import { date, scheduleQuery, schedulePatch } from './schedule-schema'
import type { AppEnv } from '../middleware/context'
import { requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import { limitByUser } from '../middleware/rate-limit'
import { isAdmin } from '../services/permissions'
import { getMySchedule, patchMySchedule } from '../services/schedules'
import { toUserSummary } from '../services/user-summary'

export const meRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser, limitByUser)

  // 3.4: 自分の情報。`adminAlert`(Node.jsのEOLの警告)は、EOLの仕組みを入れる段階で埋める
  .get('/', (c) => {
    const { config } = c.get('deps')
    const body: MeResponse = {
      user: toUserSummary(c.get('user')),
      isAdmin: isAdmin(c.get('user')),
      adminAlert: null,
      config: {
        termPrefix: config.termPrefix,
        termSuffix: config.termSuffix,
        discordGuildId: config.guildId,
      },
    }
    return c.json(body)
  })

  // 4.1: 期間内の、自分の予定と、ロック
  .get('/schedule', validated('query', scheduleQuery), async (c) => {
    const { from, to } = c.req.valid('query')
    return c.json(await getMySchedule(c.get('deps'), c.get('user'), from, to))
  })

  // 4.2: 変更する項目だけを送る。対象のユーザーは、セッションから取る(他人の予定は、書き換えられない)
  .patch(
    '/schedule/:date',
    validated('param', z.object({ date })),
    validated('json', schedulePatch),
    async (c) => {
      const { date: target } = c.req.valid('param')
      return c.json(
        await patchMySchedule(c.get('deps'), c.get('user'), target, c.req.valid('json')),
      )
    },
  )
