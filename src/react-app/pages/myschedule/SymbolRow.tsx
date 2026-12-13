import {
  isSymbolSelectable,
  statusesOf,
  SYMBOLS,
  symbolOf,
  type Symbol,
} from '../../../shared/schedule'
import { formatMonthDayWeekday, weekdayOf } from '../../../shared/time'
import type { Period, ScheduleEntry, Status } from '../../../shared/types'
import { StatusButton, type StatusTone } from '../../components/StatusButton'
import { DateLabel } from './DateLabel'
import { lockLabel } from './lock-label'
import type { RowProps } from './row-props'

const TONES: Record<Symbol, StatusTone> = { '×': 'ng', '△': 'sankaku', '○': 'ok', '◎': 'both' }

const slotText = (status: Status) => (status === 'ok' ? '○' : status === 'ng' ? '×' : '?')

/** 記号モード: 日付ごとに、×△○◎のいずれかを選ぶ(1タップで、昼夜の両方が決まる)。 */
export function SymbolRow({ date, today, entry, slots, onUpdate }: RowProps) {
  const lockedDay = (slots?.day.length ?? 0) > 0
  const lockedNight = (slots?.night.length ?? 0) > 0
  const current = entry ? symbolOf(entry.dayStatus, entry.nightStatus) : null
  const partial = entry && !current && (entry.dayStatus !== null || entry.nightStatus !== null)
  const weekend = [0, 6].includes(weekdayOf(date))

  function press(symbol: Symbol) {
    if (symbol === current) {
      // もう一度押すと、昼夜の両方が未入力に戻る(「元に戻す」で、前の値に戻せる)
      onUpdate(
        { dayStatus: null, nightStatus: null },
        { dayStatus: entry?.dayStatus ?? null, nightStatus: entry?.nightStatus ?? null },
      )
    } else {
      onUpdate(statusesOf(symbol))
    }
  }

  return (
    <li
      className={`border-b border-border px-2 py-2 ${weekend ? 'bg-black/[0.03] dark:bg-white/[0.04]' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="w-[7rem] shrink-0">
          <DateLabel date={date} isToday={date === today} />
        </div>
        <div
          className="flex gap-1"
          role="group"
          aria-label={`${formatMonthDayWeekday(date)} の予定`}
        >
          {SYMBOLS.map((symbol) => (
            <StatusButton
              key={symbol}
              label={symbol}
              tone={TONES[symbol]}
              selected={
                symbol === current &&
                isSymbolSelectable(symbol, { day: lockedDay, night: lockedNight })
              }
              disabled={!isSymbolSelectable(symbol, { day: lockedDay, night: lockedNight })}
              ariaLabel={`${formatMonthDayWeekday(date)} ${symbol}`}
              onClick={() => press(symbol)}
            />
          ))}
        </div>
        {partial && entry && (
          <span className="text-sm text-muted">
            昼{slotText(entry.dayStatus)} 夜{slotText(entry.nightStatus)}
          </span>
        )}
        <NoteLines entry={entry} slots={slots} />
      </div>
    </li>
  )
}

/**
 * 日付の行の右に、昼と夜のメモを読み取り専用で並べる(狭いと、2段目に回る)。
 * 予定のある枠は、メモの代わりに「予定あり(卓名)」を表示する。メモの編集は、×○とメモのモードで行う。
 */
function NoteLines({
  entry,
  slots,
}: {
  entry: ScheduleEntry | undefined
  slots: RowProps['slots']
}) {
  const lines = (['day', 'night'] as Period[]).flatMap((period) => {
    const lock = lockLabel(slots?.[period] ?? [])
    const note = entry ? (period === 'day' ? entry.dayNote : entry.nightNote) : null
    const text = lock ? `予定あり(${lock})` : note
    return text ? [{ period, text, locked: Boolean(lock) }] : []
  })
  if (lines.length === 0) return null
  return (
    <dl className="min-w-40 flex-1 space-y-0.5 text-sm">
      {lines.map(({ period, text, locked }) => (
        <div key={period} className="flex gap-2">
          <dt className="shrink-0 text-muted">{period === 'day' ? '昼' : '夜'}</dt>
          <dd
            className={`min-w-0 flex-1 ${locked ? 'truncate text-muted' : 'break-all'}`}
            title={text}
          >
            {text}
          </dd>
        </div>
      ))}
    </dl>
  )
}
