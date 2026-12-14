import type { NodeEolStatus } from '../../shared/types'

/** ビルドに使われたNode.jsのサポート期限(docs/06-internals.md の3.5)。 */
export function getNodeEolStatus(): NodeEolStatus {
  // ビルド時に埋め込む仕組みは、このあとの変更で入れる。それまでは、日付が分からない扱い(警告・停止なし)
  return { major: null, eolDate: null, daysLeft: null, level: 'ok', enforced: true }
}
