import { Hono } from 'hono'
import type { MeResponse } from '../../shared/types'
import type { AppEnv } from '../middleware/context'
import { requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import { limitByUser } from '../middleware/rate-limit'
import { isAdmin } from '../services/permissions'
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
