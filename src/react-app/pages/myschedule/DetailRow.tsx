import { formatMonthDayWeekday, weekdayOf } from '../../../shared/time'
import type { Period, Status } from '../../../shared/types'
import { StatusButton } from '../../components/StatusButton'
import { DateLabel } from './DateLabel'
import { lockLabel } from './lock-label'
import { NoteField } from './NoteField'
import type { RowProps } from './row-props'

const PERIOD_LABEL: Record<Period, string> = { day: '昼', night: '夜' }

/** 詳細モードの列: 日付 / 昼 / 夜。見出し(月の行)と、各行で、同じ幅にそろえる。 */
export const DETAIL_GRID = 'grid grid-cols-[5.5rem_1fr_1fr] gap-x-2'

/** ×○とメモのモード: 昼と夜を、別々に、×か○で選び、横にメモを書く。狭いと、メモは、2段目に回る。 */
export function DetailRow({ date, today, entry, slots, onUpdate }: RowProps) {
  const weekend = [0, 6].includes(weekdayOf(date))
  const label = formatMonthDayWeekday(date)

  function cell(period: Period) {
    const status: Status = entry ? (period === 'day' ? entry.dayStatus : entry.nightStatus) : null
    const note = entry ? (period === 'day' ? entry.dayNote : entry.nightNote) : null
    const locks = slots?.[period] ?? []
    const locked = locks.length > 0
    const statusKey = period === 'day' ? 'dayStatus' : 'nightStatus'
    const noteKey = period === 'day' ? 'dayNote' : 'nightNote'

    function press(next: 'ok' | 'ng') {
      // 選択中のボタンをもう一度押すと、その枠だけ未入力に戻る
      if (status === next) onUpdate({ [statusKey]: null }, { [statusKey]: status })
      else onUpdate({ [statusKey]: next })
    }

    return (
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <StatusButton
          label="×"
          tone="ng"
          selected={!locked && status === 'ng'}
          disabled={locked}
          ariaLabel={`${label} ${PERIOD_LABEL[period]} ×`}
          onClick={() => press('ng')}
        />
        <StatusButton
          label="○"
          tone="ok"
          selected={!locked && status === 'ok'}
          disabled={locked}
          ariaLabel={`${label} ${PERIOD_LABEL[period]} ○`}
          onClick={() => press('ok')}
        />
        <NoteField
          className="min-w-32 flex-1"
          label={`${label} ${PERIOD_LABEL[period]}のメモ(全員に見えます)`}
          value={note}
          onSave={(value) => onUpdate({ [noteKey]: value })}
        />
        {locked && (
          <p className="basis-full truncate text-sm text-muted">予定あり({lockLabel(locks)})</p>
        )}
      </div>
    )
  }

  return (
    <li
      className={`${DETAIL_GRID} items-center border-b border-border px-2 py-2 ${weekend ? 'bg-black/[0.03] dark:bg-white/[0.04]' : ''}`}
    >
      <DateLabel date={date} isToday={date === today} />
      {cell('day')}
      {cell('night')}
    </li>
  )
}
