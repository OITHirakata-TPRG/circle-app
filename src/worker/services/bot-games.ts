// Botのコマンドで、卓・回を特定する(docs/05-bots.md の3.3〜3.5)。

import { todayJst } from '../../shared/time'
import { findSession, findSessionGameId, listRemovableSessions } from '../db/game-sessions'
import { listActiveGamesByChannel, type GameRow } from '../db/games'
import { errors } from '../lib/errors'
import type { Deps } from './deps'
import { requireGame } from './games'
import { isAdmin } from './permissions'
import { cancelSession } from './sessions'
import type { DbUser } from './sync-plan'

export type PickResult =
  | { kind: 'ok'; game: GameRow }
  /** 卓のスレッドの外(スレッドに紐付いた、進行中の卓がない) */
  | { kind: 'outside' }
  /** 実行者がGMの卓がない */
  | { kind: 'none' }
  /** 複数あるのに、`table` の指定がない */
  | { kind: 'need_table' }

/** そのチャンネルに紐付いた、進行中の卓のうち、実行者がGM(管理者はすべて)のもの。 */
export async function manageableGames(
  deps: Deps,
  actor: Pick<DbUser, 'id' | 'isAdmin'>,
  channelId: string | undefined,
): Promise<{ linked: number; games: GameRow[] }> {
  if (!channelId) return { linked: 0, games: [] }
  const linked = await listActiveGamesByChannel(deps.db, channelId)
  return {
    linked: linked.length,
    games: linked.filter((game) => isAdmin(actor) || game.gmUserId === actor.id),
  }
}

/** `/add`、`/end-table` の、卓の特定(3.3の流れの、「日付を決める」より前まで)。 */
export async function pickGame(
  deps: Deps,
  actor: Pick<DbUser, 'id' | 'isAdmin'>,
  channelId: string | undefined,
  tableId: string | undefined,
): Promise<PickResult> {
  const { linked, games } = await manageableGames(deps, actor, channelId)
  if (linked === 0) return { kind: 'outside' }
  if (games.length === 0) return { kind: 'none' }
  if (tableId !== undefined) {
    const game = games.find((candidate) => candidate.id === tableId)
    return game ? { kind: 'ok', game } : { kind: 'none' }
  }
  const [only] = games
  return games.length === 1 && only ? { kind: 'ok', game: only } : { kind: 'need_table' }
}

export type RemovableChoice = { id: string; gameName: string; startAt: number }

/** `/remove` の候補(今日以降の回で、そのスレッドの卓のうち、実行者がGMのもの。管理者はすべて)。最大100件を返す。 */
export async function removableChoices(
  deps: Deps,
  actor: Pick<DbUser, 'id' | 'isAdmin'>,
  channelId: string | undefined,
): Promise<RemovableChoice[]> {
  if (!channelId) return []
  return listRemovableSessions(
    deps.db,
    todayJst(deps.now),
    isAdmin(actor) ? null : actor.id,
    channelId,
    100,
  )
}

/**
 * `/remove`: 回のIDから回を取り消す。実行したスレッドの卓の回だけが対象(他のスレッドの回は、見つからない扱い)。
 * 権限の確認は、`cancelSession` が行う(候補の値は、偽造できるため)。
 */
export async function removeSessionByBot(
  deps: Deps,
  actor: DbUser,
  channelId: string | undefined,
  sessionId: string,
): Promise<{ gameName: string; startAt: number; notice: 'sent' | 'skipped' | 'failed' }> {
  const gameId = await findSessionGameId(deps.db, sessionId)
  if (!gameId) throw errors.notFound()
  const game = await requireGame(deps, gameId)
  if (!channelId || game.notifyChannelId !== channelId) throw errors.notFound()
  const session = await findSession(deps.db, gameId, sessionId)
  if (!session) throw errors.notFound()
  const { notice } = await cancelSession(deps, actor, gameId, sessionId)
  return { gameName: game.name, startAt: session.startAt, notice }
}
