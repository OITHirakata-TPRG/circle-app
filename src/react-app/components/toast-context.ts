import { createContext, useContext } from 'react'

export type ToastOptions = {
  message: string
  /** 「元に戻す」など。押すと `onAction` を呼んで、トーストを閉じる */
  actionLabel?: string
  onAction?: () => void
  /** 表示する時間(ミリ秒)。既定は4秒 */
  durationMs?: number
}

export const ToastContext = createContext<((toast: ToastOptions) => void) | null>(null)

export function useToast(): (toast: ToastOptions) => void {
  const show = useContext(ToastContext)
  if (!show) throw new Error('ToastProvider の中で使ってください')
  return show
}
