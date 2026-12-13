import type { LockedSlots } from '../../../shared/schedule'
import type { ScheduleEntry, SchedulePatch } from '../../../shared/types'

export type RowProps = {
  date: string
  /** 今日(JST) */
  today: string
  entry: ScheduleEntry | undefined
  /** その日の、ロックされた枠 */
  slots: LockedSlots | undefined
  /** 更新する。解除のときは、「元に戻す」のための、前の値も渡す */
  onUpdate: (patch: SchedulePatch, undo?: SchedulePatch) => void
}
