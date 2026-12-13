import { Hono } from 'hono'
import { z } from 'zod'
import { isValidDate } from '../../shared/time'
import { validated } from '../lib/validate'
import { requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import type { AppEnv } from '../middleware/context'
import { limitByUser } from '../middleware/rate-limit'
import { getCalendar } from '../services/sessions'

const date = z.string().refine(isValidDate)
const calendarQuery = z.object({ from: date, to: date }).strict()

export const calendarRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser, limitByUser)

  // 6.6: 全体のカレンダー(進行中の卓の、確定済みの回。限定の回も含む)
  .get('/', validated('query', calendarQuery), async (c) => {
    const { from, to } = c.req.valid('query')
    return c.json(await getCalendar(c.get('deps'), c.get('user'), from, to))
  })
