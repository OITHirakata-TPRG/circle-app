import type { Lock } from '../../../shared/types'

/** ロックされた枠に出す、卓名。複数あれば「〇〇卓 他1件」(長い卓名は、表示側で省略記号にする)。 */
export function lockLabel(locks: Lock[]): string | null {
  const first = locks[0]
  if (!first) return null
  return locks.length > 1 ? `${first.gameName} 他${locks.length - 1}件` : first.gameName
}
