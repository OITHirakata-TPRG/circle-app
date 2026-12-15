import { useEffect, useMemo, useRef, useState } from 'react'
import type { UserSummary } from '../../shared/types'
import { useApi } from '../api/useApi'
import { Avatar } from './Avatar'

type Props = {
  label: string
  /** 選択中のユーザーのID */
  value: string[]
  onChange: (ids: string[]) => void
  /** 1人だけ選ぶモード */
  single?: boolean
  /** 外せないユーザー(GMなど)。チップを固定で表示する */
  fixedIds?: string[]
  /** 候補から除くユーザー */
  excludeIds?: string[]
}

/**
 * ユーザー選択(docs/02-ui.md の5章)。在籍中の全員(数KB)を、開いたときに1回だけ取得し、ブラウザの中で絞り込む。
 * 選択済みは、チップで表示し、×で外せる。
 */
export function UserPicker({
  label,
  value,
  onChange,
  single = false,
  fixedIds = [],
  excludeIds = [],
}: Props) {
  const { state, reload } = useApi<{ users: UserSummary[] }>('/api/users/options')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  // 外側を押したら閉じる。候補を押すと、そのボタンが消えて、フォーカスが外れるため、`onBlur` だけでは閉じられない
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const users = useMemo(() => (state.status === 'ready' ? state.data.users : []), [state])
  const byId = useMemo(() => new Map(users.map((user) => [user.id, user])), [users])
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase()
    return users.filter(
      (user) =>
        !value.includes(user.id) &&
        !excludeIds.includes(user.id) &&
        (q === '' || user.displayName.toLowerCase().includes(q)),
    )
  }, [users, value, excludeIds, query])

  function add(id: string) {
    onChange(single ? [id] : [...value, id])
    setQuery('')
    if (single) setOpen(false)
  }

  return (
    <div
      ref={root}
      className="space-y-2"
      onBlur={(event) => {
        // フォーカスの移り先がある(`relatedTarget`)ときだけ判定する。移り先がないときは、上の `pointerdown` が閉じる
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false)
      }}
    >
      <label className="block font-bold" htmlFor="user-picker-input">
        {label}
      </label>

      <ul className="flex flex-wrap gap-2" aria-label={`${label}(選択済み)`}>
        {value.map((id) => {
          const user = byId.get(id)
          const fixed = fixedIds.includes(id)
          return (
            <li
              key={id}
              className="flex min-h-9 items-center gap-1 rounded-full border border-border bg-surface py-0.5 pl-1 pr-2"
            >
              {user && <Avatar user={user} size={24} />}
              <span>{user?.displayName ?? '…'}</span>
              {fixed ? (
                <span className="text-sm text-muted">(固定)</span>
              ) : (
                <button
                  type="button"
                  aria-label={`${user?.displayName ?? '選択'}を外す`}
                  className="min-h-9 min-w-9 text-muted"
                  onClick={() => onChange(value.filter((other) => other !== id))}
                >
                  ×
                </button>
              )}
            </li>
          )
        })}
        {value.length === 0 && <li className="text-muted">選ばれていません</li>}
      </ul>

      {state.status === 'error' ? (
        <p className="text-danger">
          ユーザーの一覧を取得できませんでした。{' '}
          <button type="button" className="underline" onClick={reload}>
            再試行
          </button>
        </p>
      ) : (
        <div className="relative">
          <input
            id="user-picker-input"
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls="user-picker-list"
            autoComplete="off"
            placeholder="名前で絞り込む"
            value={query}
            className="min-h-11 w-full rounded border border-border bg-surface px-2"
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value)
              setOpen(true)
            }}
          />
          {open && (
            <ul
              id="user-picker-list"
              className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded border border-border bg-surface shadow-lg"
            >
              {state.status === 'loading' && <li className="px-3 py-2 text-muted">読み込み中…</li>}
              {state.status === 'ready' && candidates.length === 0 && (
                <li className="px-3 py-2 text-muted">該当する人はいません</li>
              )}
              {candidates.map((user) => (
                <li key={user.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-2 px-3 text-left hover:bg-black/5 dark:hover:bg-white/10"
                    onClick={() => add(user.id)}
                  >
                    <Avatar user={user} size={24} />
                    <span>{user.displayName}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
