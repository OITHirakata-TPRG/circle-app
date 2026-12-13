import { useState } from 'react'
import {
  isSymbolSelectable,
  statusesOf,
  SYMBOLS,
  symbolOf,
  type Symbol,
} from '../../../shared/schedule'
import { formatMonthDayWeekday, weekdayOf } from '../../../shared/time'
import type { ScheduleEntry, Status } from '../../../shared/types'
import { StatusButton, type StatusTone } from '../../components/StatusButton'
import { DateLabel } from './DateLabel'
import { lockLabel } from './lock-label'
import type { RowProps } from './row-props'

const TONES: Record<Symbol, StatusTone> = { '×': 'ng', '△': 'sankaku', '○': 'ok', '◎': 'both' }

const slotText = (status: Status) => (status === 'ok' ? '○' : status === 'ng' ? '×' : '?')

/** 記号モード: 日付ごとに、×△○◎のいずれかを選ぶ(1タップで、昼夜の両方が決まる)。 */
export function SymbolRow({ date, today, entry, slots, onUpdate }: RowProps) {
  const [showNote, setShowNote] = useState(false)
  const lockedDay = (slots?.day.length ?? 0) > 0
  const lockedNight = (slots?.night.length ?? 0) > 0
  const current = entry ? symbolOf(entry.dayStatus, entry.nightStatus) : null
  const partial = entry && !current && (entry.dayStatus !== null || entry.nightStatus !== null)
  const hasNote = Boolean(entry?.dayNote || entry?.nightNote)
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
        <div className="w-[6.5rem] shrink-0">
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
        {hasNote && (
          <button
            type="button"
            aria-label={`${formatMonthDayWeekday(date)} のメモを読む`}
            aria-expanded={showNote}
            className="min-h-11 min-w-11 text-sm text-accent underline"
            onClick={() => setShowNote((value) => !value)}
          >
            メモ
          </button>
        )}
      </div>
      <LockedLines slots={slots} />
      {showNote && entry && <NoteLines entry={entry} />}
    </li>
  )
}

/** ロックされた枠に、卓名を表示する(長い卓名は、省略記号で切る)。 */
export function LockedLines({ slots }: Pick<RowProps, 'slots'>) {
  const day = lockLabel(slots?.day ?? [])
  const night = lockLabel(slots?.night ?? [])
  if (!day && !night) return null
  return (
    <ul className="mt-1 space-y-0.5 pl-1 text-sm text-muted">
      {day && <li className="truncate">昼: 予定あり({day})</li>}
      {night && <li className="truncate">夜: 予定あり({night})</li>}
    </ul>
  )
}

function NoteLines({ entry }: { entry: ScheduleEntry }) {
  return (
    <dl className="mt-1 space-y-0.5 pl-1 text-sm">
      {entry.dayNote && (
        <div className="flex gap-2">
          <dt className="text-muted">昼</dt>
          <dd className="break-all">{entry.dayNote}</dd>
        </div>
      )}
      {entry.nightNote && (
        <div className="flex gap-2">
          <dt className="text-muted">夜</dt>
          <dd className="break-all">{entry.nightNote}</dd>
        </div>
      )}
    </dl>
  )
}
