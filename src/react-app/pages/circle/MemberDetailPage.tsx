import { useState } from 'react'
import { Link, useParams } from 'react-router'
import type { AdminMemberDetail } from '../../../shared/types'
import { apiFetch } from '../../api/client'
import { messageOf } from '../../api/messages'
import { useRanks } from '../../api/ranks'
import { useApi } from '../../api/useApi'
import { Avatar } from '../../components/Avatar'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ErrorScreen, LoadingScreen } from '../../components/Screens'
import { useToast } from '../../components/toast-context'
import { formatDateTime } from '../../format'
import { NotFoundPage } from '../NotFoundPage'
import { ScheduleEditor } from '../myschedule/ScheduleEditor'

/** メンバーの詳細(`/circle/members/:userId`)。参加している卓、予定の閲覧と編集、強制ログアウト。 */
export function MemberDetailPage() {
  const { userId = '' } = useParams()
  const { state, reload } = useApi<AdminMemberDetail>(`/api/circle/members/${userId}`)
  const toast = useToast()
  const { nameOf } = useRanks()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  if (state.status === 'loading') return <LoadingScreen />
  if (state.status === 'error') {
    return state.httpStatus === 404 ? <NotFoundPage /> : <ErrorScreen onRetry={reload} />
  }
  const member = state.data

  async function logout() {
    setBusy(true)
    try {
      await apiFetch(`/api/circle/members/${userId}/logout`, { method: 'POST' })
      toast({ message: `${member.user.displayName}さんを、ログアウトさせました` })
      setConfirming(false)
    } catch (error) {
      toast({ message: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-6">
      <p>
        <Link
          to="/circle/members"
          className="inline-flex min-h-11 items-center text-accent underline"
        >
          ← メンバーの一覧
        </Link>
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Avatar user={member.user} size={48} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold">{member.user.displayName}</h1>
          <p className="text-sm text-muted">
            {member.user.rankLevel !== null && nameOf(member.user.rankLevel)}
            {member.user.term !== null && ` / ${member.user.term}期`}
            {member.isAdmin && ' / 管理者'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="min-h-11 rounded border border-danger px-4 text-danger"
        >
          強制ログアウト
        </button>
      </div>

      {member.leftAt !== null && (
        <p className="rounded bg-warn-bg px-3 py-2">
          {formatDateTime(member.leftAt)}
          に、資格を失いました(猶予中)。在籍はDiscordが正で、ここから復帰させることはできません。
        </p>
      )}

      <section className="space-y-2" aria-labelledby="games-heading">
        <h2 id="games-heading" className="text-lg font-bold">
          参加している卓
        </h2>
        {member.games.length === 0 ? (
          <p className="text-muted">ありません。</p>
        ) : (
          <ul>
            {member.games.map((game) => (
              <li key={game.id}>
                <Link
                  to={`/games/${game.id}`}
                  className="inline-flex min-h-11 items-center text-accent underline"
                >
                  {game.name}
                </Link>
                {game.isGm && <span className="ml-2 text-sm">GM</span>}
                {game.status === 'ended' && <span className="ml-2 text-sm text-muted">終了</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="schedule-heading">
        <h2 id="schedule-heading" className="text-lg font-bold">
          予定(操作ログに残ります)
        </h2>
        <ScheduleEditor basePath={`/api/circle/members/${member.user.id}/schedule`} />
      </section>

      {confirming && (
        <ConfirmDialog
          title="強制ログアウト"
          message={`${member.user.displayName}さんの、すべての端末のログインを解除します。よろしいですか?`}
          confirmLabel="ログアウトさせる"
          busy={busy}
          onConfirm={() => void logout()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </section>
  )
}
