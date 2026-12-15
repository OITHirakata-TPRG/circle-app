import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toJstDate } from '../../../shared/time'
import type { AdminStatus, SyncCounts } from '../../../shared/types'
import { ApiError, apiFetch } from '../../api/client'
import { isUnauthorized, messageOf } from '../../api/messages'
import { useApi } from '../../api/useApi'
import { useAuth } from '../../auth/context'
import { Dialog } from '../../components/Dialog'
import { ErrorScreen, LoadingScreen } from '../../components/Screens'
import { useToast } from '../../components/toast-context'
import { formatDateTime } from '../../format'

type SyncResult = {
  dryRun: boolean
  counts: SyncCounts
  left: string[]
  returned: string[]
  created: string[]
}

const COOLDOWN_SECONDS = 60

const countsText = (counts: SyncCounts) =>
  `新規 ${counts.created}人 / 更新 ${counts.updated}人 / 資格喪失 ${counts.left}人 / 復帰 ${counts.returned}人`

const NODE_EOL_LABEL = { ok: '', warn: '注意', critical: '強い警告', expired: '期限切れ' } as const

/** 管理トップ(`/circle`)。docs/02-ui.md の6.8。 */
export function CirclePage() {
  const { state, reload } = useApi<AdminStatus>('/api/circle/status')
  if (state.status === 'loading') return <LoadingScreen />
  if (state.status === 'error') return <ErrorScreen onRetry={reload} />
  const status = state.data
  return (
    <div className="space-y-6">
      <SyncSection status={status} onChanged={reload} />
      <NodeEolSection status={status} />
      <NotifyFailures status={status} onChanged={reload} />
      <GmlessGames status={status} />
      <GracePeriod status={status} />
    </div>
  )
}

const card = 'space-y-2 rounded border border-border bg-surface p-4'

function SyncSection({ status, onChanged }: { status: AdminStatus; onChanged: () => void }) {
  const toast = useToast()
  const { reload: reloadAuth } = useAuth()
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<SyncResult | null>(null)
  // クールダウンの終わり(ミリ秒)。1分に1回まで(ドライランは対象外)
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (until <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [until])

  const remaining = Math.max(0, Math.ceil((until - now) / 1000))

  async function run(dryRun: boolean) {
    setBusy(true)
    try {
      const result = await apiFetch<SyncResult>('/api/circle/sync', {
        method: 'POST',
        body: { dryRun },
      })
      if (dryRun) {
        setPreview(result)
      } else {
        toast({ message: `同期しました(${countsText(result.counts)})` })
        setUntil(Date.now() + COOLDOWN_SECONDS * 1000)
        setNow(Date.now())
        onChanged()
      }
    } catch (error) {
      if (isUnauthorized(error)) reloadAuth()
      else {
        if (error instanceof ApiError && error.code === 'cooldown') {
          setUntil(Date.now() + (error.retryAfter ?? COOLDOWN_SECONDS) * 1000)
          setNow(Date.now())
        }
        toast({ message: messageOf(error) })
      }
    } finally {
      setBusy(false)
    }
  }

  const last = status.lastSync
  return (
    <section className={card} aria-labelledby="sync-heading">
      <h2 id="sync-heading" className="text-lg font-bold">
        同期
      </h2>
      {status.syncStale && (
        <p role="alert" className="rounded bg-warn-bg px-3 py-2 font-bold">
          36時間以上、同期に成功していません。Discordの設定や、Cronの状態を確認してください。
        </p>
      )}
      {last ? (
        <p>
          最終: {formatDateTime(last.at)}({last.source === 'cron' ? '自動' : '手動'})/{' '}
          {last.ok ? (
            <>成功{last.counts && `(${countsText(last.counts)})`}</>
          ) : (
            <span className="font-bold text-danger">失敗({last.error ?? '不明'})</span>
          )}
        </p>
      ) : (
        <p>まだ、同期の記録がありません。</p>
      )}
      <p className="text-sm text-muted">
        手動の同期では、削除は行いません(削除は、毎日3:00の自動の同期だけ)。
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(true)}
          className="min-h-11 rounded border border-border px-4 disabled:opacity-50"
        >
          ドライラン
        </button>
        <button
          type="button"
          disabled={busy || remaining > 0}
          onClick={() => void run(false)}
          className="min-h-11 rounded bg-accent px-4 font-bold text-on-accent disabled:opacity-50"
        >
          {remaining > 0 ? `同期を実行(あと${remaining}秒)` : '同期を実行'}
        </button>
      </div>
      {preview && (
        <Dialog title="ドライランの結果(何も変更していません)" onClose={() => setPreview(null)}>
          <div className="space-y-3">
            <p>{countsText(preview.counts)}</p>
            <NameList title="資格を失う" names={preview.left} />
            <NameList title="復帰" names={preview.returned} />
            <NameList title="新規" names={preview.created} />
            {Object.values(preview.counts).every((count) => count === 0) && (
              <p className="text-muted">変更はありません。</p>
            )}
          </div>
        </Dialog>
      )}
    </section>
  )
}

function NameList({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null
  return (
    <div>
      <p className="font-bold">
        {title}({names.length}人)
      </p>
      <ul className="list-inside list-disc">
        {names.map((name, index) => (
          <li key={`${index}-${name}`}>{name}</li>
        ))}
      </ul>
    </div>
  )
}

function NodeEolSection({ status }: { status: AdminStatus }) {
  const eol = status.nodeEol
  return (
    <section className={card} aria-labelledby="eol-heading">
      <h2 id="eol-heading" className="text-lg font-bold">
        Node.jsのサポート期限
      </h2>
      {eol.eolDate === null || eol.daysLeft === null ? (
        <p className="text-muted">
          Node.js {eol.major ?? ''} の期限の日付が分かりません(警告は出ません)。
        </p>
      ) : (
        <p className={eol.level === 'ok' ? '' : 'font-bold'}>
          Node.js {eol.major} のサポート終了: {eol.eolDate}(
          {eol.daysLeft >= 0 ? `あと${eol.daysLeft}日` : `${-eol.daysLeft}日前に終了`})
          {eol.level !== 'ok' && ` — ${NODE_EOL_LABEL[eol.level]}`}
        </p>
      )}
      {!eol.enforced && (
        <p className="text-sm text-danger">
          非常用の設定(NODE_EOL_ENFORCE=off)で、期限後の停止が無効になっています。早急に更新して、設定を消してください。
        </p>
      )}
    </section>
  )
}

function NotifyFailures({ status, onChanged }: { status: AdminStatus; onChanged: () => void }) {
  const toast = useToast()
  const [busyId, setBusyId] = useState<string | null>(null)

  async function resend(sessionId: string) {
    setBusyId(sessionId)
    try {
      await apiFetch(`/api/circle/sessions/${sessionId}/notify`, { method: 'POST' })
      toast({ message: '通知を再送しました' })
      onChanged()
    } catch (error) {
      toast({ message: messageOf(error) })
    } finally {
      setBusyId(null)
    }
  }

  async function dismiss(sessionId: string) {
    setBusyId(sessionId)
    try {
      await apiFetch(`/api/circle/sessions/${sessionId}/notify`, { method: 'DELETE' })
      toast({ message: '失敗した通知を、一覧から削除しました(その回は、当日通知なしになります)' })
      onChanged()
    } catch (error) {
      toast({ message: messageOf(error) })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className={card} aria-labelledby="failures-heading">
      <h2 id="failures-heading" className="text-lg font-bold">
        通知の失敗
      </h2>
      {status.notifyFailures.length === 0 ? (
        <p className="text-muted">ありません。</p>
      ) : (
        <ul className="divide-y divide-border">
          {status.notifyFailures.map((row) => (
            <li key={row.sessionId} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <Link to={`/games/${row.gameId}`} className="font-bold text-accent underline">
                  {row.gameName}
                </Link>{' '}
                {formatDateTime(row.startAt)}
                <p className="text-sm text-muted">
                  試行 {row.attempts}回 / 理由: {row.error ?? '不明'}
                </p>
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void resend(row.sessionId)}
                className="min-h-11 rounded border border-border px-4 disabled:opacity-50"
              >
                再送
              </button>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void dismiss(row.sessionId)}
                className="min-h-11 rounded border border-danger px-4 text-danger disabled:opacity-50"
              >
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function GmlessGames({ status }: { status: AdminStatus }) {
  return (
    <section className={card} aria-labelledby="gmless-heading">
      <h2 id="gmless-heading" className="text-lg font-bold">
        GM不在の卓
      </h2>
      {status.gmlessGames.length === 0 ? (
        <p className="text-muted">ありません。</p>
      ) : (
        <ul>
          {status.gmlessGames.map((game) => (
            <li key={game.id}>
              <Link
                to={`/games/${game.id}/edit`}
                className="inline-flex min-h-11 items-center text-accent underline"
              >
                {game.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function GracePeriod({ status }: { status: AdminStatus }) {
  return (
    <section className={card} aria-labelledby="grace-heading">
      <h2 id="grace-heading" className="text-lg font-bold">
        猶予中のユーザー
      </h2>
      {status.gracePeriod.length === 0 ? (
        <p className="text-muted">ありません。</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="py-1 font-medium">名前</th>
              <th className="py-1 font-medium">資格を失った日時</th>
              <th className="py-1 font-medium">削除予定日</th>
            </tr>
          </thead>
          <tbody>
            {status.gracePeriod.map((user, index) => (
              <tr key={`${index}-${user.displayName}`} className="border-b border-border">
                <td className="py-1">{user.displayName}</td>
                <td className="py-1">{formatDateTime(user.leftAt)}</td>
                <td className="py-1">{toJstDate(user.deleteAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
