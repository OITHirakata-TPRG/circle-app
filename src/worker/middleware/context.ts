import { createMiddleware } from 'hono/factory'
import type { DbUser } from '../services/sync-plan'
import type { Deps } from '../services/deps'

export type AppEnv = {
  Bindings: Env
  Variables: { deps: Deps; user: DbUser }
}

export const factory = { createMiddleware: createMiddleware<AppEnv> }
