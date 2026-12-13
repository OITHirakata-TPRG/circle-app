import { todayJst } from '../../shared/time'
import type { HomeResponse } from '../../shared/types'
import { listMyGamesWithNext } from '../db/home'
import type { Deps } from './deps'
import type { DbUser } from './sync-plan'

/** `GET /api/home`: 自分が参加している進行中の卓すべての、次の回。記入状況は、画面が `/api/me/schedule` から数える。 */
export async function getHome(deps: Deps, user: Pick<DbUser, 'id'>): Promise<HomeResponse> {
  return { games: await listMyGamesWithNext(deps.db, user.id, todayJst(deps.now)) }
}
