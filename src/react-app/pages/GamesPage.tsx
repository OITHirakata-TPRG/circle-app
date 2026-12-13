import { useState } from 'react'
import { Link } from 'react-router'
import type { GameListItem } from '../../shared/types'
import { useApi } from '../api/useApi'
import { Avatar } from '../components/Avatar'
import { ErrorScreen, LoadingScreen } from '../components/Screens'
import { formatSession } from '../format'

type Scope = 'mine' | 'all'
type Status = 'active' | 'ended'

function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={`min-h-11 rounded border px-4 ${
            value === option.value
              ? 'border-transparent bg-accent font-bold text-on-accent'
              : 'border-border bg-surface'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function GameCard({ game }: { game: GameListItem }) {
  return (
    <li>
      <Link
        to={`/games/${game.id}`}
        className={`block rounded border border-border bg-surface p-3 hover:border-accent ${
          game.status === 'ended' ? 'opacity-70' : ''
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 truncate text-lg font-bold">{game.name}</span>
          {game.status === 'ended' && <span className="rounded bg-border px-2 text-sm">終了</span>}
          {!game.notifyChannelSet && (
            <span className="rounded border border-border px-2 text-sm text-muted">
              通知先未設定
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="flex items-center gap-1">
            {game.gm ? (
              <>
                <Avatar user={game.gm} size={20} />
                <span>GM: {game.gm.displayName}</span>
              </>
            ) : (
              <span className="text-muted">GM不在</span>
            )}
          </span>
          <span>メンバー {game.memberCount}人</span>
          <span className={game.next ? '' : 'text-muted'}>
            {game.next
              ? `次回: ${formatSession(game.next.startAt, game.next.period)}`
              : '次回:未定'}
          </span>
        </div>
      </Link>
    </li>
  )
}

/** 卓の一覧(`/games`) */
export function GamesPage() {
  const [scope, setScope] = useState<Scope>('mine')
  const [status, setStatus] = useState<Status>('active')
  const { state, reload } = useApi<{ games: GameListItem[] }>(
    `/api/games?scope=${scope}&status=${status}`,
  )

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">卓</h1>
        <Link
          to="/games/new"
          className="inline-flex min-h-11 items-center rounded bg-accent px-6 font-medium text-on-accent"
        >
          卓を作る
        </Link>
      </div>
      <div className="flex flex-wrap gap-4">
        <Tabs
          label="対象"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'mine', label: '自分の卓' },
            { value: 'all', label: 'すべての卓' },
          ]}
        />
        <Tabs
          label="状態"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: '進行中' },
            { value: 'ended', label: '終了' },
          ]}
        />
      </div>

      {state.status === 'loading' && <LoadingScreen />}
      {state.status === 'error' && <ErrorScreen onRetry={reload} />}
      {state.status === 'ready' &&
        (state.data.games.length === 0 ? (
          <div className="rounded border border-border bg-surface px-3 py-6 text-center text-muted">
            <p>卓がありません。</p>
            <Link to="/games/new" className="mt-2 inline-block text-accent underline">
              卓を作る
            </Link>
          </div>
        ) : (
          <ul className="space-y-2">
            {state.data.games.map((game) => (
              <GameCard key={game.id} game={game} />
            ))}
          </ul>
        ))}
    </section>
  )
}
