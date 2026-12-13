import { useId } from 'react'
import type { ForumThread } from '../../shared/types'
import { useApi } from '../api/useApi'

type Props = {
  /** 選択中のスレッドID。未設定は null */
  value: string | null
  onChange: (id: string | null) => void
}

/**
 * 通知先(フォーラムのスレッド)の選択(docs/02-ui.md の5章、docs/01-functional.md の5.5)。
 * 一覧は、開いたときに、Discordから取得する。「更新」で、取得し直す(作った直後のスレッドも選べる)。
 * ほかの卓が使っているスレッドも選べる(参考として、卓名を表示する)。
 */
export function ThreadPicker({ value, onChange }: Props) {
  const { state, reload } = useApi<{ threads: ForumThread[] }>('/api/discord/forum-threads')
  const name = useId()
  const threads = state.status === 'ready' ? state.data.threads : []
  const known = value === null || threads.some((thread) => thread.id === value)

  return (
    <fieldset className="space-y-2">
      <legend className="flex w-full items-center justify-between font-bold">
        <span>通知先のスレッド</span>
        <button
          type="button"
          onClick={reload}
          disabled={state.status === 'loading'}
          className="min-h-11 rounded border border-border px-3 text-sm font-normal disabled:opacity-50"
        >
          更新
        </button>
      </legend>
      <p className="text-sm text-muted">
        確定・変更・取消と、当日の通知を、このスレッドに送ります。未設定の間は、通知は行われません。
      </p>

      {state.status === 'loading' && <p className="text-muted">読み込み中…</p>}
      {state.status === 'error' && (
        <p className="text-danger">
          スレッドの一覧を取得できませんでした。「更新」で、やり直してください。
        </p>
      )}

      <ul className="max-h-64 overflow-auto rounded border border-border bg-surface">
        <li>
          <label className="flex min-h-11 items-center gap-2 px-3">
            <input
              type="radio"
              name={name}
              checked={value === null}
              onChange={() => onChange(null)}
            />
            <span>未設定</span>
          </label>
        </li>
        {!known && value && (
          <li className="border-t border-border">
            <label className="flex min-h-11 items-center gap-2 px-3">
              <input type="radio" name={name} checked onChange={() => onChange(value)} />
              <span>
                現在の通知先
                <span className="ml-2 text-sm text-muted">
                  (一覧にありません。ロックされたか、タグが外れた可能性があります)
                </span>
              </span>
            </label>
          </li>
        )}
        {threads.map((thread) => {
          const others = thread.linkedGames.filter((game) => game.status === 'active')
          return (
            <li key={thread.id} className="border-t border-border">
              <label className="flex min-h-11 items-start gap-2 px-3 py-2">
                <input
                  type="radio"
                  name={name}
                  className="mt-1"
                  checked={value === thread.id}
                  onChange={() => onChange(thread.id)}
                />
                <span className="min-w-0">
                  <span className="break-all">{thread.name}</span>
                  {thread.archived && (
                    <span className="ml-2 text-sm text-muted">アーカイブ済み</span>
                  )}
                  {others.length > 0 && (
                    <span className="block break-all text-sm text-muted">
                      使用中の卓: {others.map((game) => game.name).join('、')}
                    </span>
                  )}
                </span>
              </label>
            </li>
          )
        })}
        {state.status === 'ready' && threads.length === 0 && (
          <li className="border-t border-border px-3 py-3 text-muted">
            選べるスレッドがありません。
          </li>
        )}
      </ul>
      <p className="text-sm text-muted">
        アーカイブ済みのスレッドも選べます(通知を送ると、自動で、アーカイブが解除されます)。
      </p>
    </fieldset>
  )
}
