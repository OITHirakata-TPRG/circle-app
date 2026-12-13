import { applyD1Migrations } from 'cloudflare:test'
import { env } from 'cloudflare:workers'

// 全テストの前に、マイグレーションを適用する(適用済みのものは、飛ばされる)
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
