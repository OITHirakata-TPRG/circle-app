import { Hono } from 'hono'
import { listActiveUsers } from '../db/users'
import type { AppEnv } from '../middleware/context'
import { requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import { limitByUser } from '../middleware/rate-limit'
import { toUserSummary } from '../services/user-summary'

export const userRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser, limitByUser)

  // 5.9: ユーザー選択用の、最小限の一覧(在籍中のみ、表示名順)
  .get('/options', async (c) => {
    const users = await listActiveUsers(c.get('deps').db)
    return c.json({ users: users.map(toUserSummary) })
  })
