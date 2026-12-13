import { useState } from 'react'
import { formatMonthDayWeekday, weekdayOf } from '../../../shared/time'
import type { Period, Status } from '../../../shared/types'
import { StatusButton } from '../../components/StatusButton'
import { DateLabel } from './DateLabel'
import { lockLabel } from './lock-label'
import { NoteField } from './NoteField'
import type { RowProps } from './row-props'

const PERIOD_LABEL: Record<Period, string> = { day: '昼', night: '夜' }

/** ○×とメモのモード: 昼と夜を、別々に、○か×で選び、メモを書く。 */
export function DetailRow({ date, today, entry, slots, onUpdate }: RowProps) {
  const [openNote, setOpenNote] = useState<Record<Period, boolean>>({ day: false, night: false })
  const weekend = [0, 6].includes(weekdayOf(date))
  const label = formatMonthDayWeekday(date)

  function cell(period: Period) {
    const status: Status = entry ? (period === 'day' ? entry.dayStatus : entry.nightStatus) : null
    const note = entry ? (period === 'day' ? entry.dayNote : entry.nightNote) : null
    const locks = slots?.[period] ?? []
    const locked = locks.length > 0
    const statusKey = period === 'day' ? 'dayStatus' : 'nightStatus'

    function press(next: 'ok' | 'ng') {
      // 選択中のボタンをもう一度押すと、その枠だけ未入力に戻る
      if (status === next) onUpdate({ [statusKey]: null }, { [statusKey]: status })
      else onUpdate({ [statusKey]: next })
    }

    return (
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-1">
          <StatusButton
            label="○"
            tone="ok"
            selected={!locked && status === 'ok'}
            disabled={locked}
            ariaLabel={`${label} ${PERIOD_LABEL[period]} ○`}
            onClick={() => press('ok')}
          />
          <StatusButton
            label="×"
            tone="ng"
            selected={!locked && status === 'ng'}
            disabled={locked}
            ariaLabel={`${label} ${PERIOD_LABEL[period]} ×`}
            onClick={() => press('ng')}
          />
          <button
            type="button"
            aria-label={`${label} ${PERIOD_LABEL[period]} のメモ`}
            aria-expanded={openNote[period]}
            className={`min-h-11 min-w-11 rounded text-sm underline ${note ? 'font-bold text-accent' : 'text-muted'}`}
            onClick={() => setOpenNote((value) => ({ ...value, [period]: !value[period] }))}
          >
            メモ{note ? '●' : ''}
          </button>
        </div>
        {locked && <p className="truncate text-sm text-muted">予定あり({lockLabel(locks)})</p>}
      </div>
    )
  }

  function noteField(period: Period) {
    if (!openNote[period]) return null
    const key = period === 'day' ? 'dayNote' : 'nightNote'
    return (
      <div className="px-1 pb-2">
        <NoteField
          label={`${PERIOD_LABEL[period]}のメモ(全員に見えます)`}
          value={entry ? entry[key] : null}
          onSave={(value) => onUpdate({ [key]: value })}
        />
      </div>
    )
  }

  return (
    <li
      className={`border-b border-border px-2 py-2 ${weekend ? 'bg-black/[0.03] dark:bg-white/[0.04]' : ''}`}
    >
      <div className="grid grid-cols-[5.5rem_1fr] gap-2 sm:grid-cols-[7rem_1fr_1fr]">
        <div>
          <DateLabel date={date} isToday={date === today} />
        </div>
        <div className="col-span-1 grid gap-2 sm:col-span-2 sm:grid-cols-2">
          <div>
            <p className="text-sm text-muted">昼</p>
            {cell('day')}
          </div>
          <div>
            <p className="text-sm text-muted">夜</p>
            {cell('night')}
          </div>
        </div>
      </div>
      {noteField('day')}
      {noteField('night')}
    </li>
  )
}
