import { useState } from 'react'
import { Link } from 'react-router'
import { monthProgress, type Progress } from '../../shared/schedule'
import {
  endOfNextMonth,
  formatMonthDayWeekday,
  toJstDate,
  toJstTime,
  todayJst,
} from '../../shared/time'
import type { HomeGame, HomeResponse, ScheduleResponse } from '../../shared/types'
import { useApi } from '../api/useApi'
import { useMe } from '../auth/context'
import { ErrorScreen, LoadingScreen } from '../components/Screens'

const PERIOD_LABEL = { day: '昼', night: '夜' } as const

function NextSession({ game }: { game: HomeGame }) {
  const next = game.next
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-border px-3 py-2 last:border-b-0">
      <span className="min-w-0 truncate font-bold">{game.name}</span>
      <span className={next ? '' : 'text-muted'}>
        {next
          ? `${formatMonthDayWeekday(toJstDate(next.startAt))} ${toJstTime(next.startAt)}(${PERIOD_LABEL[next.period]})`
          : '次回: 未定'}
      </span>
    </li>
  )
}

function ProgressRow({ label, progress }: { label: string; progress: Progress }) {
  const done = progress.filled >= progress.total
  return (
    <li className="flex items-baseline justify-between gap-3 px-3 py-2">
      <span>{label}</span>
      <span className={done ? 'font-bold' : ''}>
        {progress.filled}/{progress.total}日 入力済み{done && '(完了)'}
      </span>
    </li>
  )
}

/** ホーム: 次の予定(自分が参加する卓)、記入状況。カレンダーは、段階③で足す。 */
export function HomePage() {
  const me = useMe()
  // 開いた時点の今日(JST)
  const [today] = useState(() => todayJst(Math.floor(Date.now() / 1000)))
  const home = useApi<HomeResponse>('/api/home')
  const schedule = useApi<ScheduleResponse>(
    `/api/me/schedule?from=${today}&to=${endOfNextMonth(today)}`,
  )

  if (home.state.status === 'loading' || schedule.state.status === 'loading')
    return <LoadingScreen />
  if (home.state.status === 'error' || schedule.state.status === 'error') {
    return (
      <ErrorScreen
        onRetry={() => {
          home.reload()
          schedule.reload()
        }}
      />
    )
  }

  const { games } = home.state.data
  const progress = monthProgress(schedule.state.data.entries, today)

  return (
    <section className="space-y-6">
      <h1 className="text-xl font-bold">ホーム</h1>
      <p className="text-muted">{me.user.displayName} さん、こんにちは。</p>

      <section aria-labelledby="next-heading" className="space-y-2">
        <h2 id="next-heading" className="font-bold">
          次の予定
        </h2>
        {games.length === 0 ? (
          <p className="rounded border border-border bg-surface px-3 py-4 text-muted">
            参加している卓は、まだありません。
          </p>
        ) : (
          <ul className="rounded border border-border bg-surface">
            {games.map((game) => (
              <NextSession key={game.id} game={game} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="progress-heading" className="space-y-2">
        <h2 id="progress-heading" className="font-bold">
          記入状況
        </h2>
        <ul className="rounded border border-border bg-surface">
          <ProgressRow label="今月(今日から月末)" progress={progress.thisMonth} />
          <ProgressRow label="来月" progress={progress.nextMonth} />
        </ul>
        <Link
          to="/myschedule"
          className="inline-flex min-h-11 items-center rounded bg-accent px-6 font-medium text-on-accent"
        >
          自分の予定を入力する
        </Link>
      </section>
    </section>
  )
}
