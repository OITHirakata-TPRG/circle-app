import { Fragment, useMemo, useState } from 'react'
import { groupLocks } from '../../../shared/schedule'
import type { SchedulePatch } from '../../../shared/types'
import { eachDate, endOfNextMonth, formatYearMonth, todayJst } from '../../../shared/time'
import { isUnauthorized, messageOf } from '../../api/messages'
import { useMySchedule } from '../../api/schedule'
import { useAuth } from '../../auth/context'
import { ErrorScreen, LoadingScreen } from '../../components/Screens'
import { useToast } from '../../components/toast-context'
import { DETAIL_GRID, DetailRow } from './DetailRow'
import { SymbolRow } from './SymbolRow'
import { useScheduleMode, type ScheduleMode } from './use-mode'

const MODES: { value: ScheduleMode; label: string }[] = [
  { value: 'symbol', label: '通常モード(×△○◎)' },
  { value: 'detail', label: '詳細モード(昼夜別・メモ)' },
]

/**
 * 予定の入力(今日から翌月末までを、縦に並べる)。保存は、操作した時点で、すぐに行う。
 * 自分の予定(`/myschedule`)と、管理者が編集する他人の予定(`/circle/members/:userId`)で、使い回す。
 * `basePath` は、`/api/me/schedule`、または `/api/circle/members/:userId/schedule`。
 */
export function ScheduleEditor({ basePath }: { basePath: string }) {
  // 開いた時点の今日(JST)。画面を開いたまま日付をまたいでも、再読み込みするまで変えない
  const [today] = useState(() => todayJst(Math.floor(Date.now() / 1000)))
  const last = useMemo(() => endOfNextMonth(today), [today])
  const dates = useMemo(() => eachDate(today, last), [today, last])
  const [mode, setMode] = useScheduleMode()
  const { state, update, reload } = useMySchedule(today, last, basePath)
  const { reload: reloadAuth } = useAuth()
  const toast = useToast()

  const locksByDate = useMemo(
    () => (state.status === 'ready' ? groupLocks(state.locks) : new Map()),
    [state],
  )

  if (state.status === 'loading') return <LoadingScreen />
  if (state.status === 'error') return <ErrorScreen onRetry={reload} />

  /** 失敗したら、先に反映した表示は、元に戻る(`useMySchedule`)。トーストで知らせる。 */
  async function save(date: string, patch: SchedulePatch) {
    try {
      await update(date, patch)
    } catch (error) {
      if (isUnauthorized(error)) reloadAuth()
      else toast({ message: messageOf(error) })
    }
  }

  const Row = mode === 'symbol' ? SymbolRow : DetailRow

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="入力のモード" className="flex flex-wrap gap-2">
        {MODES.map((item) => (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={mode === item.value}
            onClick={() => setMode(item.value)}
            className={`min-h-11 rounded border px-4 ${
              mode === item.value
                ? 'border-transparent bg-accent font-bold text-on-accent'
                : 'border-border bg-surface'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="space-y-1 text-sm text-muted">
        {mode === 'detail' ? (
          <p>
            <span className="text-red-700 dark:text-red-400">×</span> 空いていない /{' '}
            <span className="text-green-700 dark:text-green-400">○</span> 空いている
          </p>
        ) : (
          <p>
            <span className="text-red-700 dark:text-red-400">×</span> 昼も夜も空いていない /{' '}
            <span className="text-yellow-700 dark:text-yellow-400">△</span> 夜(21:00~)だけ空いている
            / <span className="text-green-700 dark:text-green-400">○</span> 昼(13:00~)だけ空いている
            / <span className="text-blue-700 dark:text-blue-400">◎</span> 昼も夜も空いている
          </p>
        )}
        <p>選択中のボタンをもう一度押すと、未入力に戻ります。メモは全員に見えます。</p>
      </div>

      <ul className="rounded border border-border bg-surface">
        {dates.map((date, index) => {
          const heading = formatYearMonth(date)
          const showHeading = index === 0 || date.slice(0, 7) !== dates[index - 1]!.slice(0, 7)
          return (
            <Fragment key={date}>
              {showHeading && (
                // 月の見出しは、スクロールしても固定する
                <li
                  className="sticky top-0 z-10 border-b border-border bg-bg px-2 py-1 font-bold"
                  role="presentation"
                >
                  {mode === 'detail' ? (
                    <div className={`${DETAIL_GRID} items-center`}>
                      <span>{heading}</span>
                      <span className="text-center">昼 (13:00~)</span>
                      <span className="text-center">夜 (21:00~)</span>
                    </div>
                  ) : (
                    heading
                  )}
                </li>
              )}
              <Row
                date={date}
                today={today}
                entry={state.entries[date]}
                slots={locksByDate.get(date)}
                onUpdate={(patch) => void save(date, patch)}
              />
            </Fragment>
          )
        })}
      </ul>
    </div>
  )
}
