// 管理(docs/04-api.md の7章)。`/api/circle/*` の全体に、管理者のミドルウェアをかける。

import { Hono } from 'hono'
import { z } from 'zod'
import { validated } from '../lib/validate'
import { date, scheduleQuery, schedulePatch } from './schedule-schema'
import { errors } from '../lib/errors'
import { requireAdmin, requireUser } from '../middleware/auth'
import { factory } from '../middleware/context'
import { withDeps } from '../middleware/base'
import type { AppEnv } from '../middleware/context'
import { limitByUser, limitDiscord } from '../middleware/rate-limit'
import {
  forceLogout,
  getAdminMember,
  getAdminStatus,
  getAuditLogs,
  getMemberSchedule,
  listAdminMembers,
  listRanks,
  patchMemberSchedule,
} from '../services/admin'
import { getNodeEolStatus } from '../services/node-eol'
import { dismissNotifyFailure, resendNotify } from '../services/notify'
import {
  createPanel,
  editPanel,
  getPanel,
  getPanels,
  listAssignableRoles,
  removePanel,
  sendPanel,
} from '../services/role-panel'
import { manualSync } from '../services/sync'

const syncInput = z.object({ dryRun: z.boolean().optional() }).strict()

const id = z.string().min(1).max(64)
const snowflake = z.string().regex(/^\d{1,25}$/)
const emptyToNull = (value: string | null | undefined) => (value ? value : null)
const panelItem = z
  .object({
    roleId: snowflake,
    label: z.string().max(200).nullish().transform(emptyToNull),
    emojiName: z.string().max(64).nullish().transform(emptyToNull),
    emojiId: snowflake.nullish().transform(emptyToNull),
    emojiAnimated: z.boolean().default(false),
  })
  .strict()
  .refine((item) => item.emojiId === null || item.emojiName !== null)
const panelInput = z
  .object({
    channelId: snowflake,
    content: z.string().trim().min(1).max(2000),
    items: z.array(panelItem).max(25),
  })
  .strict()
const deletePanelQuery = z
  .object({ deleteMessage: z.enum(['true', 'false']).default('true') })
  .strict()

const logsQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    before: z.string().min(1).max(200).optional(),
    actor: id.optional(),
    action: z.string().min(1).max(64).optional(),
    from: date.optional(),
    to: date.optional(),
  })
  .strict()
const membersQuery = z
  .object({
    q: z.string().max(50).optional(),
    rank: z.coerce.number().int().min(1).max(99).optional(),
    term: z.coerce.number().int().min(1).max(999).optional(),
  })
  .strict()

/** ロール付与Botを使わない設定(`DISABLE_BOT_ROLES=1`)のとき、パネルとDiscordの一覧のAPIは404 */
const requireRolesBot = factory.createMiddleware(async (c, next) => {
  if (!c.get('deps').config.rolesBotEnabled) throw errors.notFound()
  await next()
})

export const circleRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser, requireAdmin, limitByUser)

  // 7.1: 管理トップ
  .get('/status', async (c) =>
    c.json(await getAdminStatus(c.get('deps'), getNodeEolStatus(c.get('deps')))),
  )

  // 7.3: 操作ログ(新しい順)
  .get('/logs', validated('query', logsQuery), async (c) =>
    c.json(await getAuditLogs(c.get('deps'), c.req.valid('query'))),
  )

  // 7.4: メンバー
  .get('/members', validated('query', membersQuery), async (c) =>
    c.json(await listAdminMembers(c.get('deps'), c.req.valid('query'))),
  )
  .get('/members/:userId', validated('param', z.object({ userId: id })), async (c) =>
    c.json(await getAdminMember(c.get('deps'), c.req.valid('param').userId)),
  )
  .get(
    '/members/:userId/schedule',
    validated('param', z.object({ userId: id })),
    validated('query', scheduleQuery),
    async (c) => {
      const { from, to } = c.req.valid('query')
      return c.json(await getMemberSchedule(c.get('deps'), c.req.valid('param').userId, from, to))
    },
  )
  .patch(
    '/members/:userId/schedule/:date',
    validated('param', z.object({ userId: id, date })),
    validated('json', schedulePatch),
    async (c) => {
      const { userId, date: target } = c.req.valid('param')
      return c.json(
        await patchMemberSchedule(
          c.get('deps'),
          c.get('user'),
          userId,
          target,
          c.req.valid('json'),
        ),
      )
    },
  )
  .post('/members/:userId/logout', validated('param', z.object({ userId: id })), async (c) => {
    await forceLogout(c.get('deps'), c.get('user'), c.req.valid('param').userId)
    return c.body(null, 204)
  })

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

  // 階級の番号と、ロールの名前
  .get('/ranks', limitDiscord, async (c) => c.json(await listRanks(c.get('deps'))))

  // 7.5: 失敗した通知の削除(一覧から外す。通知は送らない)
  .delete(
    '/sessions/:sid/notify',
    validated('param', z.object({ sid: z.string().min(1).max(64) })),
    async (c) => {
      await dismissNotifyFailure(c.get('deps'), c.get('user'), c.req.valid('param').sid)
      return c.body(null, 204)
    },
  )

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

  // 7.6: ロール付与パネル
  .use('/role-panels', requireRolesBot)
  .use('/role-panels/*', requireRolesBot)
  .use('/discord/*', requireRolesBot)
  .get('/role-panels', async (c) => c.json(await getPanels(c.get('deps'))))
  .post('/role-panels', limitDiscord, validated('json', panelInput), async (c) =>
    c.json(await createPanel(c.get('deps'), c.get('user'), c.req.valid('json')), 201),
  )
  .get('/role-panels/:id', validated('param', z.object({ id })), async (c) =>
    c.json(await getPanel(c.get('deps'), c.req.valid('param').id)),
  )
  .patch(
    '/role-panels/:id',
    limitDiscord,
    validated('param', z.object({ id })),
    validated('json', panelInput),
    async (c) =>
      c.json(
        await editPanel(c.get('deps'), c.get('user'), c.req.valid('param').id, c.req.valid('json')),
      ),
  )
  .delete(
    '/role-panels/:id',
    limitDiscord,
    validated('param', z.object({ id })),
    validated('query', deletePanelQuery),
    async (c) =>
      c.json(
        await removePanel(
          c.get('deps'),
          c.get('user'),
          c.req.valid('param').id,
          c.req.valid('query').deleteMessage === 'true',
        ),
      ),
  )
  .post('/role-panels/:id/send', limitDiscord, validated('param', z.object({ id })), async (c) =>
    c.json(await sendPanel(c.get('deps'), c.get('user'), c.req.valid('param').id)),
  )
  .get('/discord/roles', limitDiscord, async (c) =>
    c.json({ items: await listAssignableRoles(c.get('deps')) }),
  )
  .get('/discord/emojis', limitDiscord, async (c) =>
    c.json({ items: await c.get('deps').discord.listEmojis() }),
  )
  .get('/discord/channels', limitDiscord, async (c) =>
    c.json({ items: await c.get('deps').discord.listTextChannels() }),
  )
