// 開発用の機能(docs/07-development.md の4章)。本番のビルドには含めない(`app.ts` で、`import.meta.env.DEV` のときだけ読み込む)。
// 次の3つをすべて満たすときだけ動く(それ以外は404): `DEV_LOGIN=1`、ホストが localhost / 127.0.0.1、開発用のビルド。

import { Hono } from 'hono'
import { setCookie } from 'hono/cookie'
import { z } from 'zod'
import { loadEnv } from '../env'
import { errors } from '../lib/errors'
import { log } from '../lib/log'
import { validated } from '../lib/validate'
import { withDeps } from '../middleware/base'
import type { AppEnv } from '../middleware/context'
import { AuthFailure, loginErrorOf, loginWithDiscordId, SESSION_SECONDS } from '../services/auth'
import { displayNameOf } from '../services/eligibility'
import { runHourlyNotify } from '../services/notify'
import { runDailySync } from '../services/sync'
import { MOCK_MEMBERS } from './fixtures'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])

const loginInput = z.object({ discordId: z.string().regex(/^\d+$/) }).strict()

export const devRoutes = new Hono<AppEnv>()
  .use('*', async (c, next) => {
    const { devLogin } = loadEnv(c.env)
    if (!devLogin || !LOCAL_HOSTS.has(new URL(c.req.url).hostname)) throw errors.notFound()
    await next()
  })
  .use('*', withDeps)

  // ログイン画面に出す、開発用ログインの選択肢(モックのメンバー。Botは除く)
  .get('/users', (c) =>
    c.json({
      users: MOCK_MEMBERS.filter((member) => !member.user.bot).map((member) => ({
        discordId: member.user.id,
        label: `${displayNameOf(member)}(${member.user.username})`,
      })),
    }),
  )

  // セッションの発行は、本物のログインと、同じ関数を使う(利用資格の判定も、本番と同じ経路を通る)
  .post('/login', validated('json', loginInput), async (c) => {
    const { discordId } = c.req.valid('json')
    try {
      const { token } = await loginWithDiscordId(c.get('deps'), discordId, undefined)
      setCookie(c, 'session', token, {
        prefix: 'host',
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: SESSION_SECONDS,
      })
      return c.json({ ok: true })
    } catch (error) {
      if (error instanceof AuthFailure) {
        // 本物の `/callback` と同じく、理由はログにだけ残す(画面には、2種類の文言だけ)
        log('auth.fail', { reason: error.reason, discordId: error.discordId, provider: 'dev' })
        return c.json({ error: loginErrorOf(error.reason) }, 400)
      }
      throw error
    }
  })

  // Cronの手動実行(毎時の通知 / 毎日3:00の同期・削除)
  .post('/cron/notify', async (c) => c.json(await runHourlyNotify(c.get('deps'))))
  .post('/cron/sync', async (c) => c.json(await runDailySync(c.get('deps'))))
