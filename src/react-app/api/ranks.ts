import type { RankInfo } from '../../shared/types'
import { useApi } from './useApi'

/** 階級の名前(ロール名)。取得できなければ、番号で代用する。 */
export function useRanks(): { ranks: RankInfo[]; nameOf: (level: number) => string } {
  const { state } = useApi<{ items: RankInfo[] }>('/api/circle/ranks')
  const ranks = state.status === 'ready' ? state.data.items : []
  return {
    ranks,
    nameOf: (level) => ranks.find((rank) => rank.level === level)?.name ?? `階級${level}`,
  }
}
