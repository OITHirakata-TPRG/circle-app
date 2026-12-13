import { notifyStateOf } from '../../shared/session'
import type { SessionDetail } from '../../shared/types'
import { listParticipants, type SessionRow } from '../db/game-sessions'
import type { Deps } from './deps'
import { toUserSummary } from './user-summary'

/**
 * 回の表示用の形にする。限定の回の参加者は、まとめて1回で取得する。
 * 当日通知の項目(`notifyAt`、`notifyState`)は、GM・管理者(`canSeeNotify`)にだけ入れる。
 */
export async function toSessionDetails(
  deps: Deps,
  rows: SessionRow[],
  canSeeNotify: boolean,
): Promise<SessionDetail[]> {
  const selectedIds = rows.filter((row) => row.audience === 'selected').map((row) => row.id)
  const participants = await listParticipants(deps.db, selectedIds)
  return rows.map((row) => ({
    id: row.id,
    gameId: row.gameId,
    date: row.date,
    period: row.period,
    startAt: row.startAt,
    audience: row.audience,
    participants:
      row.audience === 'selected' ? (participants.get(row.id) ?? []).map(toUserSummary) : null,
    notifyAt: canSeeNotify ? row.notifyAt : null,
    notifyState: canSeeNotify ? notifyStateOf(row) : null,
  }))
}
