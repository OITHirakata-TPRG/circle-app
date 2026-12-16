import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { AdminMember, AuditLogItem, AuditLogResponse } from '../../../shared/types'
import { apiFetch } from '../../api/client'
import { messageOf } from '../../api/messages'
import { useApi } from '../../api/useApi'
import { ErrorScreen } from '../../components/Screens'
import { formatDateTime } from '../../format'

// 操作の種類(docs/04-api.md の9章)
const ACTIONS: [string, string][] = [
  ['game.create', '卓の作成'],
  ['game.update', '卓の更新'],
  ['game.delete', '卓の削除'],
  ['game.members.update', '卓のメンバーの変更'],
  ['session.create', '回の作成'],
  ['session.update', '回の更新'],
  ['session.delete', '回の削除'],
  ['session.notify.resend', '通知の再送'],
  ['schedule.admin_update', '他人の予定の変更'],
  ['user.force_logout', '強制ログアウト'],
  ['members.sync', '同期'],
  ['members.purge', '削除(期限切れ)'],
  ['node.eol.notice', 'Node.jsの期限の通知'],
  ['rolepanel.create', 'パネルの作成'],
  ['rolepanel.update', 'パネルの更新'],
  ['rolepanel.delete', 'パネルの削除'],
  ['rolepanel.send', 'パネルの送信'],
]
const ACTION_LABEL = new Map(ACTIONS)

type Filter = { actor: string; action: string; from: string; to: string }
const EMPTY: Filter = { actor: '', action: '', from: '', to: '' }

function pathOf(filter: Filter, before: string | null): string {
  const params = new URLSearchParams({ limit: '50' })
  for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value)
  if (before) params.set('before', before)
  return `/api/circle/logs?${params.toString()}`
}

const field = 'min-h-11 w-full rounded border border-border bg-surface px-2'

/** 操作ログ(`/circle/logs`)。新しい順。絞り込みと、「もっと見る」。 */
export function LogsPage() {
  const members = useApi<{ items: AdminMember[] }>('/api/circle/members')
  const [draft, setDraft] = useState<Filter>(EMPTY)
  const [applied, setApplied] = useState<Filter>(EMPTY)
  const [items, setItems] = useState<AuditLogItem[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (filter: Filter) => {
    setStatus('loading')
    try {
      const body = await apiFetch<AuditLogResponse>(pathOf(filter, null))
      setItems(body.items)
      setNext(body.nextCursor)
      setStatus('ready')
    } catch {
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    void load(applied)
  }, [applied, load])

  async function loadMore() {
    if (!next) return
    setMore(true)
    setError(null)
    try {
      const body = await apiFetch<AuditLogResponse>(pathOf(applied, next))
      setItems((current) => [...current, ...body.items])
      setNext(body.nextCursor)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setMore(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setApplied(draft)
  }

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-bold">操作ログ</h1>
      <p className="text-sm text-muted">90日経過すると自動で削除されます。</p>
      <form onSubmit={submit} className="grid gap-2 md:grid-cols-4 md:items-end">
        <label className="block">
          操作者
          <select
            value={draft.actor}
            onChange={(event) => setDraft({ ...draft, actor: event.target.value })}
            className={field}
          >
            <option value="">すべて</option>
            <option value="system">システム(自動)</option>
            {members.state.status === 'ready' &&
              members.state.data.items.map((member) => (
                <option key={member.user.id} value={member.user.id}>
                  {member.user.displayName}
                </option>
              ))}
          </select>
        </label>
        <label className="block">
          種類
          <select
            value={draft.action}
            onChange={(event) => setDraft({ ...draft, action: event.target.value })}
            className={field}
          >
            <option value="">すべて</option>
            {ACTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          期間(から)
          <input
            type="date"
            value={draft.from}
            onChange={(event) => setDraft({ ...draft, from: event.target.value })}
            className={field}
          />
        </label>
        <label className="block">
          期間(まで)
          <input
            type="date"
            value={draft.to}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
            className={field}
          />
        </label>
        <div className="flex gap-2 md:col-span-4">
          <button
            type="submit"
            className="min-h-11 rounded bg-accent px-6 font-bold text-on-accent"
          >
            絞り込む
          </button>
          <button
            type="button"
            className="min-h-11 rounded border border-border px-4"
            onClick={() => {
              setDraft(EMPTY)
              setApplied(EMPTY)
            }}
          >
            解除
          </button>
        </div>
      </form>

      {status === 'error' && <ErrorScreen onRetry={() => void load(applied)} />}
      {status === 'loading' && <p role="status">読み込み中…</p>}
      {status === 'ready' &&
        (items.length === 0 ? (
          <p className="text-muted">該当する記録がありません。</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="py-1 pr-2 font-medium">日時</th>
                  <th className="py-1 pr-2 font-medium">操作者</th>
                  <th className="py-1 pr-2 font-medium">操作</th>
                  <th className="py-1 font-medium">要約</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b border-border align-top">
                    <td className="whitespace-nowrap py-1 pr-2">{formatDateTime(item.at)}</td>
                    <td className="py-1 pr-2">
                      {item.actorName}
                      {item.byAdmin && (
                        <span className="ml-1 text-xs text-muted">(管理者権限)</span>
                      )}
                    </td>
                    <td className="py-1 pr-2">
                      {ACTION_LABEL.get(item.action) ?? item.action}
                      <span className="block text-xs text-muted">
                        {item.source === 'discord'
                          ? 'Discord'
                          : item.source === 'cron'
                            ? '自動'
                            : 'Web'}
                      </span>
                    </td>
                    <td className="break-all py-1 font-mono text-xs">{item.detail ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {next && status === 'ready' && (
        <button
          type="button"
          disabled={more}
          onClick={() => void loadMore()}
          className="min-h-11 rounded border border-border px-6 disabled:opacity-50"
        >
          もっと見る
        </button>
      )}
    </section>
  )
}
