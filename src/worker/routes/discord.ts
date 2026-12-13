// Discordの情報(docs/04-api.md の5.10)。

import { Hono } from 'hono'
import { requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import type { AppEnv } from '../middleware/context'
import { limitDiscord } from '../middleware/rate-limit'
import { listForumThreads } from '../services/forum'

export const discordRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser)

  // 5.10: 通知先の候補。呼び出しのたびに、Discordから取得する(キャッシュしない)
  .get('/forum-threads', limitDiscord, async (c) =>
    c.json({ threads: await listForumThreads(c.get('deps')) }),
  )
