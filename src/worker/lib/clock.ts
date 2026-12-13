import { loadEnv } from '../env'

/**
 * 現在時刻(UNIX秒)。`DEV_NOW` は、開発用のビルドで、`DEV_LOGIN=1` のときだけ効く
 * (docs/07-development.md の4.3・4.4)。
 */
export function nowSeconds(env: Env): number {
  if (import.meta.env.DEV) {
    const raw = loadEnv(env)
    if (raw.devLogin && raw.devNow) {
      const millis = Date.parse(raw.devNow)
      if (!Number.isNaN(millis)) return Math.floor(millis / 1000)
    }
  }
  return Math.floor(Date.now() / 1000)
}
