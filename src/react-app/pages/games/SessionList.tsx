import { useState } from 'react'
import { Link } from 'react-router'
import type { SessionDetail, NotifyState } from '../../../shared/types'
import { apiFetch } from '../../api/client'
import { messageOf } from '../../api/messages'
import { Avatar } from '../../components/Avatar'
import { useToast } from '../../components/toast-context'
import { formatSession } from '../../format'

const NOTIFY_LABEL: Record<NotifyState, string> = {
  none: '当日通知なし',
  pending: '通知: 送信待ち',
  retrying: '通知: 再試行中',
  failed: '通知: 失敗',
  sent: '通知: 送信済み',
}

/** 回の一覧(これからの回、過去の回)。限定の回は、参加者のアイコンを並べる。GM・管理者には、通知の状態と、編集ボタン。 */
export function SessionList({
  sessions,
  gameId,
  canManage,
  empty,
}: {
  sessions: SessionDetail[]
  gameId: string
  canManage: boolean
  empty: string
}) {
  if (sessions.length === 0) return <p className="text-muted">{empty}</p>
  return (
    <ul className="divide-y divide-border rounded border border-border bg-surface">
      {sessions.map((session) => (
        <li key={session.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
          <span className="font-bold">{formatSession(session.startAt, session.period)}</span>
          {session.participants && (
            <ul className="flex -space-x-1" aria-label="参加者">
              {session.participants.map((user) => (
                <li key={user.id} title={user.displayName}>
                  <Avatar user={user} size={24} />
                  <span className="sr-only">{user.displayName}</span>
                </li>
              ))}
            </ul>
          )}
          {session.notifyState && (
            <span className="text-sm text-muted">{NOTIFY_LABEL[session.notifyState]}</span>
          )}
          {canManage && (
            <Link
              to={`/games/${gameId}?session=${session.id}`}
              className="ml-auto inline-flex min-h-11 items-center px-2 text-accent underline"
            >
              編集
            </Link>
          )}
        </li>
      ))}
    </ul>
  )
}

/** 過去の回: 直近5件と、「もっと見る」。 */
export function PastSessions({
  gameId,
  initial,
  initialCursor,
  canManage,
}: {
  gameId: string
  initial: SessionDetail[]
  initialCursor: string | null
  canManage: boolean
}) {
  const toast = useToast()
  const [items, setItems] = useState(initial)
  const [cursor, setCursor] = useState(initialCursor)
  const [busy, setBusy] = useState(false)

  async function more() {
    if (!cursor || busy) return
    setBusy(true)
    try {
      const page = await apiFetch<{ items: SessionDetail[]; nextCursor: string | null }>(
        `/api/games/${gameId}/sessions?before=${encodeURIComponent(cursor)}&limit=5`,
      )
      setItems((current) => [...current, ...page.items])
      setCursor(page.nextCursor)
    } catch (error) {
      toast({ message: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <SessionList
        sessions={items}
        gameId={gameId}
        canManage={canManage}
        empty="過去の回は、ありません。"
      />
      {cursor && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void more()}
          className="min-h-11 rounded border border-border px-4 disabled:opacity-50"
        >
          もっと見る
        </button>
      )}
    </div>
  )
}
