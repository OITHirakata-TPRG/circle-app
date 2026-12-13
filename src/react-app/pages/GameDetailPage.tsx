import { Link, useParams, useSearchParams } from 'react-router'
import { endOfNextMonth, todayJst } from '../../shared/time'
import type { AvailabilityResponse, GameDetail, Period } from '../../shared/types'
import { useState } from 'react'
import { useApi } from '../api/useApi'
import { useMe } from '../auth/context'
import { Avatar } from '../components/Avatar'
import { ErrorScreen, LoadingScreen } from '../components/Screens'
import { Availability } from './games/Availability'
import { SessionDialog } from './games/SessionDialog'
import { PastSessions, SessionList } from './games/SessionList'
import { NotFoundPage } from './NotFoundPage'

const isPeriod = (value: string | null): value is Period => value === 'day' || value === 'night'

/** 卓の詳細(`/games/:id`)。回の作成・編集は、URLの `?session=` で開くモーダル。 */
export function GameDetailPage() {
  const { id = '' } = useParams()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const [today] = useState(() => todayJst(Math.floor(Date.now() / 1000)))
  const last = endOfNextMonth(today)
  const detail = useApi<GameDetail>(`/api/games/${id}`)
  const availability = useApi<AvailabilityResponse>(
    `/api/games/${id}/availability?from=${today}&to=${last}`,
  )

  if (detail.state.status === 'loading') return <LoadingScreen />
  if (detail.state.status === 'error') {
    return detail.state.httpStatus === 404 ? (
      <NotFoundPage />
    ) : (
      <ErrorScreen onRetry={detail.reload} />
    )
  }
  const game = detail.state.data

  const sessionParam = params.get('session')
  const editing = game.upcomingSessions.find((s) => s.id === sessionParam) ?? null
  const dialogOpen =
    game.permissions.canManageSessions && (sessionParam === 'new' || editing !== null)
  const closeDialog = () => {
    const next = new URLSearchParams(params)
    for (const key of ['session', 'date', 'period']) next.delete(key)
    setParams(next, { replace: true })
  }
  const reloadAll = () => {
    detail.reload()
    availability.reload()
  }
  const channelUrl = game.notify
    ? `https://discord.com/channels/${me.config.discordGuildId}/${game.notify.channelId}`
    : null

  return (
    <section className="space-y-8">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 break-all text-xl font-bold">{game.name}</h1>
          {game.status === 'ended' && <span className="rounded bg-border px-2 text-sm">終了</span>}
          {game.permissions.canEdit && (
            <Link
              to={`/games/${game.id}/edit`}
              className="ml-auto inline-flex min-h-11 items-center rounded border border-border px-4"
            >
              編集
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="flex items-center gap-1">
            {game.gm ? (
              <>
                <Avatar user={game.gm} size={24} />
                GM: {game.gm.displayName}
              </>
            ) : (
              <span className="text-muted">GM不在</span>
            )}
          </span>
          {channelUrl ? (
            <a
              href={channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent underline"
            >
              通知先のスレッド(Discord)
            </a>
          ) : (
            <span className="text-muted">通知先未設定</span>
          )}
        </div>
      </header>

      <section aria-labelledby="upcoming" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="upcoming" className="text-lg font-bold">
            これからの回
          </h2>
          {game.permissions.canManageSessions && (
            <Link
              to={`/games/${game.id}?session=new`}
              className="inline-flex min-h-11 items-center rounded bg-accent px-4 font-medium text-on-accent"
            >
              回を追加
            </Link>
          )}
        </div>
        <SessionList
          sessions={game.upcomingSessions}
          gameId={game.id}
          canManage={game.permissions.canManageSessions}
          empty="これからの回は、ありません。"
        />
      </section>

      <section aria-labelledby="availability" className="space-y-2">
        <h2 id="availability" className="text-lg font-bold">
          空き状況
        </h2>
        {availability.state.status === 'loading' && <LoadingScreen />}
        {availability.state.status === 'error' && <ErrorScreen onRetry={availability.reload} />}
        {availability.state.status === 'ready' && (
          <Availability
            data={availability.state.data}
            from={today}
            to={last}
            gameId={game.id}
            canManage={game.permissions.canManageSessions}
          />
        )}
      </section>

      <section aria-labelledby="past" className="space-y-2">
        <h2 id="past" className="text-lg font-bold">
          過去の回
        </h2>
        <PastSessions
          key={`${game.id}-${game.pastSessions.items[0]?.id ?? ''}`}
          gameId={game.id}
          initial={game.pastSessions.items}
          initialCursor={game.pastSessions.nextCursor}
          canManage={false}
        />
      </section>

      <section aria-labelledby="members" className="space-y-2">
        <h2 id="members" className="text-lg font-bold">
          メンバー
        </h2>
        <ul className="flex flex-wrap gap-2">
          {game.members.map((member) => (
            <li
              key={member.id}
              className="flex min-h-9 items-center gap-1 rounded-full border border-border bg-surface py-0.5 pl-1 pr-3"
            >
              <Avatar user={member} size={24} />
              {member.displayName}
              {member.id === game.gm?.id && <span className="text-sm text-accent">GM</span>}
            </li>
          ))}
        </ul>
      </section>

      {dialogOpen && (
        <SessionDialog
          key={sessionParam}
          gameId={game.id}
          gm={game.gm}
          members={game.members}
          session={editing}
          initial={{
            date: params.get('date'),
            period: isPeriod(params.get('period')) ? (params.get('period') as Period) : null,
          }}
          onDone={() => {
            closeDialog()
            reloadAll()
          }}
          onClose={closeDialog}
        />
      )}
    </section>
  )
}
