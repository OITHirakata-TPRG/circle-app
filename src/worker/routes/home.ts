import { Hono } from 'hono'
import type { AppEnv } from '../middleware/context'
import { requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import { limitByUser } from '../middleware/rate-limit'
import { getHome } from '../services/home'

export const homeRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser, limitByUser)

  // 3.5: 自分が参加している進行中の卓すべての、次の回
  .get('/', async (c) => c.json(await getHome(c.get('deps'), c.get('user'))))
