// DiscordのInteractionsの入口(docs/04-api.md の8章)。署名の検証が最初。本体は `interactions/`。

import { Hono } from 'hono'
import { loadEnv } from '../env'
import { handleInteraction, type BotName } from '../interactions/handle'
import type { Interaction } from '../interactions/types'
import { verifySignature } from '../interactions/verify'
import { errors } from '../lib/errors'
import type { AppEnv } from '../middleware/context'
import { createDeps } from '../services/deps'

const BOTS: BotName[] = ['main', 'roles', 'dice']

export const interactionRoutes = new Hono<AppEnv>().post('/:bot', async (c) => {
  const bot = BOTS.find((name) => name === c.req.param('bot'))
  if (!bot) throw errors.notFound()

  // 使わない設定のBotは、署名の検証もせず、404(docs/06-internals.md の3.2)
  const config = loadEnv(c.env)
  if ((bot === 'roles' && !config.rolesBotEnabled) || (bot === 'dice' && !config.diceBotEnabled)) {
    throw errors.notFound()
  }

  // 署名の検証が最初。ヘッダーがなければ、DBやDiscordに触れずに401
  const signature = c.req.header('X-Signature-Ed25519')
  const timestamp = c.req.header('X-Signature-Timestamp')
  const publicKey = config.publicKeys[bot]
  const body = await c.req.text()
  if (!publicKey || !(await verifySignature(body, signature, timestamp, publicKey))) {
    return c.json({ error: { code: 'unauthorized', message: 'ログインが必要です' } }, 401)
  }

  let interaction: Interaction
  try {
    interaction = JSON.parse(body) as Interaction
  } catch {
    throw errors.validation('リクエストの形式が正しくありません')
  }

  const response = await handleInteraction({
    deps: await createDeps(c.env, new URL(c.req.url).origin),
    bot,
    interaction,
    origin: new URL(c.req.url).origin,
    defer: (work) => c.executionCtx.waitUntil(work),
  })
  return c.json(response)
})
