import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { DEFAULT_NOTIFY_HOUR } from '../../../shared/session'
import {
  endOfNextMonth,
  formatMonthDayWeekday,
  jstHour,
  toJstDate,
  toJstTime,
  todayJst,
} from '../../../shared/time'
import type {
  Audience,
  Period,
  SessionDetail,
  SessionInput,
  SessionPreview,
  SessionResult,
  UserSummary,
} from '../../../shared/types'
import { apiFetch } from '../../api/client'
import { messageOf } from '../../api/messages'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog } from '../../components/Dialog'
import { useToast } from '../../components/toast-context'
import { PERIOD_LABEL } from '../../format'

/** 昼なら13:00、夜なら21:00が、開始時刻の初期値(docs/01-functional.md の6.2) */
const DEFAULT_TIME: Record<Period, string> = { day: '13:00', night: '21:00' }
const PREVIEW_DELAY_MS = 400

type Props = {
  gameId: string
  gm: UserSummary | null
  members: UserSummary[]
  /** 編集する回。新規は null */
  session: SessionDetail | null
  /** 新規のときの初期値(「この枠で確定」から) */
  initial: { date: string | null; period: Period | null }
  /** 保存・取消のあと。一覧を読み直して、閉じる */
  onDone: () => void
  onClose: () => void
}

type Form = {
  date: string
  startTime: string
  /** 0〜23、または 'none'(通知しない) */
  notifyHour: number | 'none'
  audience: Audience
  memberIds: string[]
  notice: boolean
}

const periodOfTime = (time: string): Period => (Number(time.slice(0, 2)) < 19 ? 'day' : 'night')

function initialForm(
  session: SessionDetail | null,
  initial: Props['initial'],
  today: string,
): Form {
  if (session) {
    return {
      date: session.date,
      startTime: toJstTime(session.startAt),
      notifyHour: session.notifyAt === null ? 'none' : jstHour(session.notifyAt),
      audience: session.audience,
      memberIds: session.participants?.map((user) => user.id) ?? [],
      notice: true,
    }
  }
  return {
    date: initial.date ?? today,
    startTime: DEFAULT_TIME[initial.period ?? 'night'],
    notifyHour: DEFAULT_NOTIFY_HOUR,
    audience: 'all',
    memberIds: [],
    notice: true,
  }
}

const toInput = (form: Form, gmId: string | null): SessionInput => ({
  date: form.date,
  startTime: form.startTime,
  notifyHour: form.notifyHour === 'none' ? null : form.notifyHour,
  audience: form.audience,
  memberIds: form.audience === 'selected' ? form.memberIds.filter((id) => id !== gmId) : undefined,
  notice: form.notice,
})

/** 回の作成・編集(モーダル)。入力のたびに、実際の通知日時と、警告を更新する。警告があっても、確定は押せる。 */
export function SessionDialog({ gameId, gm, members, session, initial, onDone, onClose }: Props) {
  const toast = useToast()
  const [today] = useState(() => todayJst(Math.floor(Date.now() / 1000)))
  const [baseline] = useState(() => initialForm(session, initial, today))
  const [form, setForm] = useState<Form>(baseline)
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [preview, setPreview] = useState<
    | { status: 'idle' }
    | { status: 'ready'; data: SessionPreview }
    | { status: 'error'; message: string }
  >({ status: 'idle' })

  const gmId = gm?.id ?? null
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((current) => ({ ...current, [key]: value }))
  const period = periodOfTime(form.startTime)
  const inputKey = JSON.stringify(toInput(form, gmId))

  // 確認の欄(何も保存しない)。入力が止まってから、問い合わせる
  useEffect(() => {
    if (!form.date || !/^\d{2}:\d{2}$/.test(form.startTime)) return
    let cancelled = false
    const timer = setTimeout(() => {
      apiFetch<SessionPreview>(`/api/games/${gameId}/sessions/preview`, {
        method: 'POST',
        body: JSON.parse(inputKey),
      })
        .then((data) => !cancelled && setPreview({ status: 'ready', data }))
        .catch((error) => !cancelled && setPreview({ status: 'error', message: messageOf(error) }))
    }, PREVIEW_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [gameId, inputKey, form.date, form.startTime])

  const changes = useMemo(() => {
    // 変更では、変えた項目だけを送る(通知時刻を触っていなければ、当日通知の状態を、リセットしない)
    const patch: Partial<SessionInput> = {}
    const now = toInput(form, gmId)
    const before = toInput(baseline, gmId)
    if (now.date !== before.date) patch.date = now.date
    if (now.startTime !== before.startTime) patch.startTime = now.startTime
    if (now.notifyHour !== before.notifyHour) patch.notifyHour = now.notifyHour
    if (
      now.audience !== before.audience ||
      JSON.stringify([...(now.memberIds ?? [])].sort()) !==
        JSON.stringify([...(before.memberIds ?? [])].sort())
    ) {
      patch.audience = now.audience
      if (now.audience === 'selected') patch.memberIds = now.memberIds
    }
    if (Object.keys(patch).length > 0) patch.notice = form.notice
    return patch
  }, [form, baseline, gmId])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      let result: SessionResult | null = null
      if (session === null) {
        result = await apiFetch<SessionResult>(`/api/games/${gameId}/sessions`, {
          method: 'POST',
          body: toInput(form, gmId),
        })
      } else if (Object.keys(changes).length > 0) {
        result = await apiFetch<SessionResult>(`/api/games/${gameId}/sessions/${session.id}`, {
          method: 'PATCH',
          body: changes,
        })
      }
      toast({ message: session === null ? '回を確定しました' : '回を保存しました' })
      if (result?.notice === 'failed') {
        toast({ message: '通知の送信に失敗しました。手動でお知らせください', durationMs: 8000 })
      }
      onDone()
    } catch (error) {
      toast({ message: messageOf(error) })
      setBusy(false)
    }
  }

  async function cancelSession() {
    if (!session || busy) return
    setBusy(true)
    try {
      const result = await apiFetch<{ notice: SessionResult['notice'] }>(
        `/api/games/${gameId}/sessions/${session.id}?notice=${form.notice}`,
        { method: 'DELETE' },
      )
      toast({
        message:
          result.notice === 'failed'
            ? '回を取り消しました。通知の送信に失敗しました。手動でお知らせください'
            : '回を取り消しました',
        durationMs: result.notice === 'failed' ? 8000 : undefined,
      })
      onDone()
    } catch (error) {
      toast({ message: messageOf(error) })
      setBusy(false)
      setConfirmCancel(false)
    }
  }

  const fieldClass = 'min-h-11 w-full rounded border border-border bg-surface px-2'
  const title = session ? '回を編集' : '回を追加'

  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="session-date" className="block font-bold">
              日付
            </label>
            <input
              id="session-date"
              type="date"
              required
              min={today}
              max={endOfNextMonth(today)}
              value={form.date}
              className={fieldClass}
              onChange={(event) => set('date', event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="session-time" className="block font-bold">
              開始時刻
            </label>
            <input
              id="session-time"
              type="time"
              required
              value={form.startTime}
              className={fieldClass}
              onChange={(event) => set('startTime', event.target.value)}
            />
            <p className="text-sm text-muted">{PERIOD_LABEL[period]}の回になります</p>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="session-notify" className="block font-bold">
            通知時刻
          </label>
          <select
            id="session-notify"
            value={String(form.notifyHour)}
            className={fieldClass}
            onChange={(event) =>
              set('notifyHour', event.target.value === 'none' ? 'none' : Number(event.target.value))
            }
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>
                {hour}時
              </option>
            ))}
            <option value="none">通知しない</option>
          </select>
        </div>

        <fieldset className="space-y-2">
          <legend className="font-bold">参加者</legend>
          <div className="flex gap-4">
            {(['all', 'selected'] as const).map((value) => (
              <label key={value} className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name="audience"
                  checked={form.audience === value}
                  onChange={() => set('audience', value)}
                />
                {value === 'all' ? '全員' : '選択'}
              </label>
            ))}
          </div>
          {form.audience === 'selected' && (
            <ul className="space-y-1 rounded border border-border p-2">
              {members.map((member) => {
                const fixed = member.id === gmId
                const checked = fixed || form.memberIds.includes(member.id)
                return (
                  <li key={member.id}>
                    <label className="flex min-h-11 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={fixed}
                        onChange={() =>
                          set(
                            'memberIds',
                            checked
                              ? form.memberIds.filter((id) => id !== member.id)
                              : [...form.memberIds, member.id],
                          )
                        }
                      />
                      {member.displayName}
                      {fixed && <span className="text-sm text-muted">(GM・固定)</span>}
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </fieldset>

        <div>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={form.notice}
              onChange={(event) => set('notice', event.target.checked)}
            />
            {session ? '変更の通知を送る' : '通知を送る'}
          </label>
          {/* TODO(段階④): 通知の送信を実装したら、この注記を外す */}
          <p className="text-sm text-muted">通知の送信は、まだ行われません(準備中です)。</p>
        </div>

        <section
          aria-label="確認"
          aria-live="polite"
          className="space-y-2 rounded border border-border p-3"
        >
          <h3 className="font-bold">確認</h3>
          {preview.status === 'idle' && (
            <p className="text-muted">日付と時刻を入力してください。</p>
          )}
          {preview.status === 'error' && <p className="text-danger">{preview.message}</p>}
          {preview.status === 'ready' && <PreviewView data={preview.data} />}
        </section>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {session ? (
            <button
              type="button"
              disabled={busy}
              className="min-h-11 rounded border border-danger px-4 text-danger disabled:opacity-50"
              onClick={() => setConfirmCancel(true)}
            >
              この回を取り消す
            </button>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded bg-accent px-6 font-medium text-on-accent disabled:opacity-50"
          >
            {session ? '保存' : '確定'}
          </button>
        </div>
      </form>

      {confirmCancel && session && (
        <ConfirmDialog
          title="回を取り消しますか"
          message={`${formatMonthDayWeekday(session.date)}の回を取り消します。この操作は、元に戻せません。`}
          confirmLabel="取り消す"
          busy={busy}
          onConfirm={() => void cancelSession()}
          onCancel={() => setConfirmCancel(false)}
        />
      )}
    </Dialog>
  )
}

function names(users: UserSummary[]) {
  return users.map((user) => user.displayName).join('、')
}

function PreviewView({ data }: { data: SessionPreview }) {
  const { warnings } = data
  const none =
    warnings.unavailable.length === 0 &&
    warnings.conflicts.length === 0 &&
    warnings.unanswered.length === 0
  return (
    <>
      <p>
        {data.notifyAt === null
          ? '当日通知なし'
          : `${formatMonthDayWeekday(toJstDate(data.notifyAt))} ${toJstTime(data.notifyAt)} に通知されます`}
      </p>
      <p className="text-sm text-muted">参加者 {data.participants.length}人</p>
      {none ? (
        <p>警告はありません。</p>
      ) : (
        <ul className="space-y-1">
          {warnings.unavailable.length > 0 && <li>× の人: {names(warnings.unavailable)}</li>}
          {warnings.conflicts.length > 0 && (
            <li>
              予定が重なる人:{' '}
              {warnings.conflicts.map((c) => `${c.user.displayName}(${c.gameName})`).join('、')}
            </li>
          )}
          {warnings.unanswered.length > 0 && <li>未入力の人: {names(warnings.unanswered)}</li>}
        </ul>
      )}
    </>
  )
}
