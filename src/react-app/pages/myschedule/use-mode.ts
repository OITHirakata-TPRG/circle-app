import { useCallback, useState } from 'react'

export type ScheduleMode = 'symbol' | 'detail'

const STORAGE_KEY = 'schedule-mode'

function read(): ScheduleMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'detail' ? 'detail' : 'symbol'
  } catch {
    return 'symbol'
  }
}

/** 入力のモード。選んだモードは、その端末に記憶する(保存できなくても、動くように `try/catch` で囲む)。 */
export function useScheduleMode(): [ScheduleMode, (mode: ScheduleMode) => void] {
  const [mode, setMode] = useState<ScheduleMode>(read)
  const change = useCallback((next: ScheduleMode) => {
    setMode(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // 記憶できなくても、使える
    }
  }, [])
  return [mode, change]
}
