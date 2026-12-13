import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { eachDate, formatSlashDate } from '../../../shared/time'
import type {
  AvailabilityResponse,
  Period,
  ScheduleEntry,
  SessionDetail,
  UserSummary,
} from '../../../shared/types'
import { toJstTime } from '../../../shared/time'
import { Avatar } from '../../components/Avatar'
import { DEFAULT_TIME, PERIOD_LABEL } from '../../format'

type Cell = 'ok' | 'ng' | 'none'

type Row = {
  date: string
  period: Period
  cells: { user: UserSummary; cell: Cell; note: string | null }[]
  allOk: boolean
  confirmed: SessionDetail | undefined
}

function buildRows(data: AvailabilityResponse, from: string, to: string): Row[] {
  const entryOf = new Map<string, ScheduleEntry>()
  const lockOf = new Map<string, string>()
  for (const member of data.members) {
    for (const entry of member.entries) entryOf.set(`${member.user.id}|${entry.date}`, entry)
    for (const lock of member.locks)
      lockOf.set(`${member.user.id}|${lock.date}|${lock.period}`, lock.gameName)
  }
  const rows: Row[] = []
  for (const date of eachDate(from, to)) {
    for (const period of ['day', 'night'] as const) {
      const cells = data.members.map(({ user }) => {
        const entry = entryOf.get(`${user.id}|${date}`)
        const status = entry ? (period === 'day' ? entry.dayStatus : entry.nightStatus) : null
        const note = entry ? (period === 'day' ? entry.dayNote : entry.nightNote) : null
        const lock = lockOf.get(`${user.id}|${date}|${period}`)
        // ロックされた枠は、×と同じ扱い。メモには、「卓あり(卓名)」を表示する
        const cell: Cell = lock ? 'ng' : status === 'ok' ? 'ok' : status === 'ng' ? 'ng' : 'none'
        return { user, cell, note: lock ? `卓あり(${lock})` : note }
      })
      rows.push({
        date,
        period,
        cells,
        // GMを含む全員が○で、ロックがない枠。未入力が1人でもいれば、ハイライトしない
        allOk: cells.length > 0 && cells.every(({ cell }) => cell === 'ok'),
        confirmed: data.sessions.find((s) => s.date === date && s.period === period),
      })
    }
  }
  return rows
}

function CellView({ cell, note }: { cell: Cell; note: string | null }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex min-w-16 flex-col items-center text-center">
      {cell === 'ok' ? (
        <span className="text-green-700 dark:text-green-400">○</span>
      ) : cell === 'ng' ? (
        <span className="text-red-700 dark:text-red-400">×</span>
      ) : (
        <span className="text-muted">-</span>
      )}
      {note && (
        // メモは、1行に切り詰めて表示し、タップで全文を読める
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className={`max-w-24 text-center text-xs text-muted ${open ? 'whitespace-normal break-all' : 'truncate'}`}
        >
          {note}
        </button>
      )}
    </div>
  )
}

/** 卓の空き状況(行 = 日付 × 昼/夜、列 = メンバー)。GM・管理者は、各枠から確定に進める。 */
export function Availability({
  data,
  from,
  to,
  gameId,
  canManage,
}: {
  data: AvailabilityResponse
  from: string
  to: string
  gameId: string
  canManage: boolean
}) {
  const [onlyAllOk, setOnlyAllOk] = useState(false)
  const rows = useMemo(() => buildRows(data, from, to), [data, from, to])
  const shown = onlyAllOk ? rows.filter((row) => row.allOk) : rows

  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="表示" className="flex gap-2">
        {[
          { value: false, label: 'すべて表示' },
          { value: true, label: '全員○の枠だけ' },
        ].map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={onlyAllOk === option.value}
            onClick={() => setOnlyAllOk(option.value)}
            className={`min-h-11 rounded border px-4 ${
              onlyAllOk === option.value
                ? 'border-transparent bg-accent font-bold text-on-accent'
                : 'border-border bg-surface'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded border border-border bg-surface px-3 py-4 text-muted">
          全員○の枠は、まだありません。
        </p>
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded border border-border bg-surface">
          <table className="w-full border-collapse text-center">
            <thead className="sticky top-0 z-20 bg-surface">
              <tr>
                {/* 日付と帯の列は、横にスクロールしても固定する */}
                <th
                  scope="col"
                  className="sticky left-0 z-30 w-24 min-w-24 bg-surface px-2 py-1 text-center"
                >
                  日付
                </th>
                <th scope="col" className="sticky left-24 z-30 w-12 min-w-12 bg-surface px-2 py-1">
                  帯
                </th>
                {data.members.map(({ user }) => (
                  <th key={user.id} scope="col" className="min-w-20 px-2 py-1 font-normal">
                    <div className="flex flex-col items-center">
                      <Avatar user={user} size={24} />
                      <span className="max-w-20 truncate text-sm">{user.displayName}</span>
                    </div>
                  </th>
                ))}
                <th scope="col" className="w-28 min-w-28 px-2 py-1">
                  確定
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => {
                // 日付のセルは、昼と夜で共通にする(両方が表示されているときだけ、2行を結合)
                const previous = shown[index - 1]
                const next = shown[index + 1]
                const mergedWithPrevious = previous?.date === row.date
                const mergedWithNext = next?.date === row.date
                return (
                  <tr key={`${row.date}-${row.period}`} className="border-t border-border">
                    {!mergedWithPrevious && (
                      <th
                        scope="row"
                        rowSpan={mergedWithNext ? 2 : 1}
                        className="sticky left-0 z-10 border-r border-border bg-surface px-2 py-1 text-center font-normal"
                      >
                        {formatSlashDate(row.date)}
                      </th>
                    )}
                    <td className="sticky left-24 z-10 bg-surface px-2 py-1">
                      {PERIOD_LABEL[row.period]}
                    </td>
                    {row.cells.map(({ user, cell, note }) => (
                      <td key={user.id} className="px-2 py-1 text-center align-middle">
                        <CellView cell={cell} note={note} />
                      </td>
                    ))}
                    <td className="px-2 py-1 text-center text-sm">
                      {row.confirmed ? (
                        <span className="font-bold">
                          確定: {toJstTime(row.confirmed.startAt)}〜
                        </span>
                      ) : canManage ? (
                        <Link
                          to={`/games/${gameId}?session=new&date=${row.date}&period=${row.period}`}
                          aria-label={`この枠で確定(${DEFAULT_TIME[row.period]})`}
                          className={`inline-flex min-h-7 items-center whitespace-nowrap rounded px-2 text-xs font-medium ${
                            row.allOk
                              ? 'bg-accent text-on-accent'
                              : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200'
                          }`}
                        >
                          + {DEFAULT_TIME[row.period]}
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
