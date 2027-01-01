import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import type { GameDetail, NoticeResult } from '../../shared/types'
import { apiFetch } from '../api/client'
import { messageOf } from '../api/messages'
import { useApi } from '../api/useApi'
import { useMe } from '../auth/context'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ErrorScreen, LoadingScreen } from '../components/Screens'
import { useToast } from '../components/toast-context'
import { ThreadPicker } from '../components/ThreadPicker'
import { UserPicker } from '../components/UserPicker'
import { NotFoundPage } from './NotFoundPage'

const NAME_MAX = 50

/** 卓の編集(`/games/:id/edit`)。GM・管理者だけ。通知先のスレッドも、ここで選ぶ。 */
export function GameEditPage() {
  const { id = '' } = useParams()
  const { state, reload } = useApi<GameDetail>(`/api/games/${id}`)
  if (state.status === 'loading') return <LoadingScreen />
  if (state.status === 'error') {
    return state.httpStatus === 404 ? <NotFoundPage /> : <ErrorScreen onRetry={reload} />
  }
  return <EditForm game={state.data} />
}

type Failure = { field: string; message: string }

function EditForm({ game }: { game: GameDetail }) {
  const me = useMe()
  const navigate = useNavigate()
  const toast = useToast()
  const [name, setName] = useState(game.name)
  const [ended, setEnded] = useState(game.status === 'ended')
  const [notice, setNotice] = useState(true)
  const [members, setMembers] = useState(game.members.map((member) => member.id))
  const [gmIds, setGmIds] = useState(game.gm ? [game.gm.id] : [])
  const [notifyChannelId, setNotifyChannelId] = useState<string | null>(
    game.notify?.channelId ?? null,
  )
  const [busy, setBusy] = useState(false)
  const [failures, setFailures] = useState<Failure[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)

  // 権限のない人は、卓の詳細へ移し、トーストを表示する
  if (!game.permissions.canEdit) return <Redirect gameId={game.id} />

  const gmId = gmIds[0] ?? null
  // 新しいGMは、自動でメンバーに加わる。GMは、メンバーから外せない
  const allMembers = gmId && !members.includes(gmId) ? [...members, gmId] : members
  const valid = name.trim().length >= 1 && (gmId !== null || game.gm === null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    const found: Failure[] = []
    // 名前・状態・GMは1つのAPI、メンバーは別のAPI。一部だけ失敗したときは、どの項目が失敗したかを表示する
    const patch: Record<string, unknown> = {}
    if (name.trim() !== game.name) patch.name = name.trim()
    if (ended !== (game.status === 'ended')) patch.status = ended ? 'ended' : 'active'
    if (me.isAdmin && gmId && gmId !== game.gm?.id) patch.gmUserId = gmId
    if (notifyChannelId !== (game.notify?.channelId ?? null))
      patch.notifyChannelId = notifyChannelId
    if (patch.status === 'ended') patch.notice = notice
    let noticeFailed = false
    try {
      if (Object.keys(patch).length > 0) {
        const result = await apiFetch<{ notice: NoticeResult | null }>(`/api/games/${game.id}`, {
          method: 'PATCH',
          body: patch,
        })
        noticeFailed = result.notice === 'failed'
      }
    } catch (error) {
      found.push({ field: '名前・状態・GM・通知先', message: messageOf(error) })
    }
    const before = game.members
      .map((member) => member.id)
      .sort()
      .join()
    if ([...allMembers].sort().join() !== before) {
      try {
        // GMを変えたあとの、新しいGMを含めて送る
        await apiFetch(`/api/games/${game.id}/members`, {
          method: 'PUT',
          body: { userIds: allMembers },
        })
      } catch (error) {
        found.push({ field: 'メンバー', message: messageOf(error) })
      }
    }
    setBusy(false)
    if (found.length === 0) {
      // 投稿に失敗しても、卓は保存されている(詳細へ移したうえで、知らせる)
      if (noticeFailed) {
        toast({
          message:
            '卓は保存しましたが、終了の通知先への投稿に失敗しました。必要なら、手動でお知らせください',
          durationMs: 8000,
        })
      } else {
        toast({ message: '保存しました' })
      }
      navigate(`/games/${game.id}`)
    } else {
      setFailures(found)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await apiFetch(`/api/games/${game.id}`, { method: 'DELETE' })
      toast({ message: '卓を削除しました' })
      navigate('/games')
    } catch (error) {
      toast({ message: messageOf(error) })
      setBusy(false)
      setConfirmDelete(false)
    }
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-6">
      <h1 className="text-xl font-bold">卓を編集</h1>

      <div className="space-y-1">
        <label htmlFor="game-name" className="block font-bold">
          名前
        </label>
        <input
          id="game-name"
          type="text"
          required
          value={name}
          className="min-h-11 w-full rounded border border-border bg-surface px-2"
          onChange={(event) => setName([...event.target.value].slice(0, NAME_MAX).join(''))}
        />
      </div>

      <div role="radiogroup" aria-label="状態" className="flex gap-2">
        {[
          { value: false, label: '進行中' },
          { value: true, label: '終了' },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            role="radio"
            aria-checked={ended === option.value}
            onClick={() => setEnded(option.value)}
            className={`min-h-11 rounded border px-4 ${
              ended === option.value
                ? 'border-transparent bg-accent font-bold text-on-accent'
                : 'border-border bg-surface'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {ended && (
        <p className="text-sm text-muted">
          終了から180日で、卓・回・メンバーの情報が削除されます。
        </p>
      )}
      {ended && notifyChannelId && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={notice}
            onChange={(event) => setNotice(event.target.checked)}
          />
          終了したことを、通知先に投稿する
        </label>
      )}

      <UserPicker
        label="メンバー"
        value={allMembers}
        onChange={setMembers}
        fixedIds={gmId ? [gmId] : []}
      />

      {me.isAdmin && <UserPicker label="GM(管理者のみ)" single value={gmIds} onChange={setGmIds} />}

      <ThreadPicker value={notifyChannelId} onChange={setNotifyChannelId} />

      {failures.length > 0 && (
        <div role="alert" className="space-y-1 rounded border border-danger p-3 text-danger">
          <p className="font-bold">一部の項目を保存できませんでした。</p>
          <ul>
            {failures.map((failure) => (
              <li key={failure.field}>
                {failure.field}: {failure.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <button
        type="submit"
        disabled={busy || !valid}
        className="min-h-11 rounded bg-accent px-6 font-medium text-on-accent disabled:opacity-50"
      >
        保存
      </button>

      <div className="border-t border-border pt-4">
        <button
          type="button"
          disabled={busy}
          className="min-h-11 text-sm text-danger underline"
          onClick={() => setConfirmDelete(true)}
        >
          この卓を削除する
        </button>
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title="卓を削除しますか"
          message={`「${game.name}」と、回・メンバーの情報を削除します。この操作は、元に戻せません。`}
          confirmLabel="削除する"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </form>
  )
}

function Redirect({ gameId }: { gameId: string }) {
  const toast = useToast()
  useState(() => {
    toast({ message: 'この操作を行う権限がありません' })
  })
  return <Navigate to={`/games/${gameId}`} replace />
}
