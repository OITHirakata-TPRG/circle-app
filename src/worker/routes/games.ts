// 卓と回(docs/04-api.md の5章・6章)。入口は薄く、本体は `services/`。

import { Hono } from 'hono'
import { z } from 'zod'
import { isValidTime } from '../../shared/session'
import { isValidDate } from '../../shared/time'
import { validated } from '../lib/validate'
import { requireUser } from '../middleware/auth'
import { withDeps } from '../middleware/base'
import type { AppEnv } from '../middleware/context'
import { limitByUser } from '../middleware/rate-limit'
import {
  createGameWithNotice,
  getAvailability,
  getGameDetail,
  getGameList,
  getPastSessions,
  patchGameWithNotice,
  putMembers,
  removeGame,
} from '../services/games'
import { assertRange } from '../services/range'
import { cancelSession, createSession, patchSession, previewSession } from '../services/sessions'
import { listPastLimit } from './games-schema'

const id = z.string().min(1).max(64)
const date = z.string().refine(isValidDate)
const userIds = z.array(id).max(100)
// 通知先(フォーラムのスレッドID)は、DiscordのIDの形式。対象のフォーラム・タグ・ロックの確認は、サービス側(Discordに問い合わせる)
const channelId = z.string().regex(/^\d{1,25}$/)

const gameName = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => [...value].length >= 1 && [...value].length <= 50)

const listQuery = z
  .object({
    scope: z.enum(['mine', 'all']).default('mine'),
    status: z.enum(['active', 'ended']).default('active'),
  })
  .strict()
const createInput = z
  .object({
    name: gameName,
    notifyChannelId: channelId.nullable().optional(),
    memberIds: userIds.optional(),
    notice: z.boolean().optional(),
  })
  .strict()
const patchInput = z
  .object({
    name: gameName.optional(),
    status: z.enum(['active', 'ended']).optional(),
    notifyChannelId: channelId.nullable().optional(),
    gmUserId: id.optional(),
    notice: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0)
const membersInput = z.object({ userIds }).strict()
const pastQuery = z.object({ before: z.string().max(40).optional(), limit: listPastLimit }).strict()
const availabilityQuery = z.object({ from: date.optional(), to: date.optional() }).strict()

const sessionFields = {
  date,
  startTime: z.string().refine(isValidTime),
  notifyHour: z.number().int().min(0).max(23).nullable().optional(),
  audience: z.enum(['all', 'selected']).optional(),
  memberIds: userIds.optional(),
  notice: z.boolean().optional(),
}
const sessionInput = z.object(sessionFields).strict()
const sessionPatch = z
  .object({
    ...sessionFields,
    date: date.optional(),
    startTime: sessionFields.startTime.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0)
const cancelQuery = z.object({ notice: z.enum(['true', 'false']).optional() }).strict()

const gameParam = z.object({ id })
const sessionParam = z.object({ id, sid: id })

export const gameRoutes = new Hono<AppEnv>()
  .use('*', withDeps, requireUser, limitByUser)

  // 5.1
  .get('/', validated('query', listQuery), async (c) => {
    const { scope, status } = c.req.valid('query')
    return c.json({ games: await getGameList(c.get('deps'), c.get('user'), scope, status) })
  })

  // 5.2: 作成した人が、GMとメンバーになる
  .post('/', validated('json', createInput), async (c) => {
    const result = await createGameWithNotice(
      c.get('deps'),
      c.get('user'),
      c.req.valid('json'),
      new URL(c.req.url).origin,
    )
    return c.json(result, 201)
  })

  // 5.3
  .get('/:id', validated('param', gameParam), async (c) =>
    c.json(await getGameDetail(c.get('deps'), c.get('user'), c.req.valid('param').id)),
  )

  // 5.4: 過去の回
  .get('/:id/sessions', validated('param', gameParam), validated('query', pastQuery), async (c) => {
    const { before, limit } = c.req.valid('query')
    return c.json(
      await getPastSessions(c.get('deps'), c.get('user'), c.req.valid('param').id, before, limit),
    )
  })

  // 5.5
  .patch('/:id', validated('param', gameParam), validated('json', patchInput), async (c) => {
    const { notice } = await patchGameWithNotice(
      c.get('deps'),
      c.get('user'),
      c.req.valid('param').id,
      c.req.valid('json'),
      new URL(c.req.url).origin,
    )
    return c.json({ notice })
  })

  // 5.6
  .put('/:id/members', validated('param', gameParam), validated('json', membersInput), async (c) =>
    c.json(
      await putMembers(
        c.get('deps'),
        c.get('user'),
        c.req.valid('param').id,
        c.req.valid('json').userIds,
      ),
    ),
  )

  // 5.7
  .delete('/:id', validated('param', gameParam), async (c) => {
    await removeGame(c.get('deps'), c.get('user'), c.req.valid('param').id)
    return c.body(null, 204)
  })

  // 5.8
  .get(
    '/:id/availability',
    validated('param', gameParam),
    validated('query', availabilityQuery),
    async (c) => {
      const { from, to } = c.req.valid('query')
      if (from && to) assertRange(from, to)
      return c.json(
        await getAvailability(c.get('deps'), c.get('user'), c.req.valid('param').id, from, to),
      )
    },
  )

  // 6.2: 確定前の確認(何も保存しない)
  .post(
    '/:id/sessions/preview',
    validated('param', gameParam),
    validated('json', sessionInput),
    async (c) =>
      c.json(
        await previewSession(
          c.get('deps'),
          c.get('user'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
      ),
  )

  // 6.3
  .post(
    '/:id/sessions',
    validated('param', gameParam),
    validated('json', sessionInput),
    async (c) =>
      c.json(
        await createSession(
          c.get('deps'),
          c.get('user'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        201,
      ),
  )

  // 6.4
  .patch(
    '/:id/sessions/:sid',
    validated('param', sessionParam),
    validated('json', sessionPatch),
    async (c) => {
      const { id: gameId, sid } = c.req.valid('param')
      return c.json(
        await patchSession(c.get('deps'), c.get('user'), gameId, sid, c.req.valid('json')),
      )
    },
  )

  // 6.5
  .delete(
    '/:id/sessions/:sid',
    validated('param', sessionParam),
    validated('query', cancelQuery),
    async (c) => {
      const { id: gameId, sid } = c.req.valid('param')
      const sendNotice = c.req.valid('query').notice !== 'false'
      return c.json(await cancelSession(c.get('deps'), c.get('user'), gameId, sid, sendNotice))
    },
  )
