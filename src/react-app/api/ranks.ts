import { useEffect, useSyncExternalStore } from 'react'
import type { RankInfo } from '../../shared/types'
import { apiFetch } from './client'

// 階級の名前(ロール名)。`GET /api/circle/ranks` は、Discordを呼び、回数の制限もあるので(docs/04-api.md の7.4.1)、
// 画面を移るたびに取り直さず、ページを開いている間は、1回の取得を使い回す。
// 同時に呼ばれたときは、1つの取得を共有する。失敗したときは、保存せず、次に画面を開いたときに、やり直す。

let loaded: RankInfo[] | null = null
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function load(): void {
  if (loaded !== null || inflight !== null) return
  inflight = apiFetch<{ items: RankInfo[] }>('/api/circle/ranks')
    .then((data) => {
      loaded = data.items
      for (const listener of listeners) listener()
    })
    .catch(() => undefined)
    .finally(() => {
      inflight = null
    })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * 階級の一覧と、番号から名前を引く関数。**取得できるまでは、名前を空にする**(「階級2」のような代わりの表示は出さない)。
 * 取得できたあとで、一覧にない番号(ロールが削除されたなど)だけが、「階級N」になる。
 */
export function useRanks(): { ranks: RankInfo[]; nameOf: (level: number) => string } {
  const ranks = useSyncExternalStore(subscribe, () => loaded)
  useEffect(load, [])
  return {
    ranks: ranks ?? [],
    nameOf: (level) =>
      ranks === null ? '' : (ranks.find((rank) => rank.level === level)?.name ?? `階級${level}`),
  }
}
