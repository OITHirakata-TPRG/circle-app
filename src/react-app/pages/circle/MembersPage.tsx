import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { AdminMember } from '../../../shared/types'
import { useRanks } from '../../api/ranks'
import { useApi } from '../../api/useApi'
import { useMe } from '../../auth/context'
import { Avatar } from '../../components/Avatar'
import { ErrorScreen, LoadingScreen } from '../../components/Screens'

type Filter = { q: string; rank: string; term: string }

const field = 'min-h-11 w-full rounded border border-border bg-surface px-2'

function queryOf(filter: Filter): string {
  const params = new URLSearchParams()
  if (filter.q.trim()) params.set('q', filter.q.trim())
  if (filter.rank) params.set('rank', filter.rank)
  if (filter.term) params.set('term', filter.term)
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** メンバーの一覧(`/circle/members`)。名前、階級、期で絞り込む。 */
export function MembersPage() {
  const me = useMe()
  const { ranks, nameOf } = useRanks()
  const [draft, setDraft] = useState<Filter>({ q: '', rank: '', term: '' })
  const [applied, setApplied] = useState<Filter>(draft)
  const { state, reload } = useApi<{ items: AdminMember[] }>(
    `/api/circle/members${queryOf(applied)}`,
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    setApplied(draft)
  }

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-bold">メンバー</h1>
      <form onSubmit={submit} className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
        <label className="block">
          名前
          <input
            type="search"
            value={draft.q}
            maxLength={50}
            onChange={(event) => setDraft({ ...draft, q: event.target.value })}
            className={field}
          />
        </label>
        <label className="block">
          階級
          <select
            value={draft.rank}
            onChange={(event) => setDraft({ ...draft, rank: event.target.value })}
            className={field}
          >
            <option value="">すべて</option>
            {ranks.map((rank) => (
              <option key={rank.level} value={rank.level}>
                {rank.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          {me.config.termPrefix}期{me.config.termSuffix === '期' ? '' : me.config.termSuffix}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={999}
            value={draft.term}
            onChange={(event) => setDraft({ ...draft, term: event.target.value })}
            className={field}
          />
        </label>
        <button type="submit" className="min-h-11 rounded bg-accent px-6 font-bold text-on-accent">
          絞り込む
        </button>
      </form>

      {state.status === 'loading' && <LoadingScreen />}
      {state.status === 'error' && <ErrorScreen onRetry={reload} />}
      {state.status === 'ready' &&
        (state.data.items.length === 0 ? (
          <p className="text-muted">該当するメンバーがいません。</p>
        ) : (
          <ul className="divide-y divide-border rounded border border-border bg-surface">
            {state.data.items.map((member) => (
              <li key={member.user.id}>
                <Link
                  to={`/circle/members/${member.user.id}`}
                  className="flex min-h-11 items-center gap-3 px-3 py-2 hover:bg-border"
                >
                  <Avatar user={member.user} size={32} />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {member.user.displayName}
                  </span>
                  <span className="text-sm text-muted">
                    {member.user.rankLevel !== null && nameOf(member.user.rankLevel)}
                    {member.user.term !== null && ` ${member.user.term}期`}
                  </span>
                  {member.isAdmin && (
                    <span className="rounded border border-border px-2 text-xs">管理者</span>
                  )}
                  {member.leftAt !== null && (
                    <span className="rounded border border-danger px-2 text-xs text-danger">
                      猶予中
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </section>
  )
}
