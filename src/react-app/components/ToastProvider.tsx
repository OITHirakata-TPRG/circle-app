import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ToastContext, type ToastOptions } from './toast-context'

type Shown = ToastOptions & { id: number }

/** 結果の表示(成功、失敗)。「元に戻す」付きのものは、数秒間表示する(docs/02-ui.md の5章・8章)。 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Shown | null>(null)
  const nextId = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const close = useCallback(() => {
    clearTimeout(timer.current)
    setToast(null)
  }, [])

  const show = useCallback((options: ToastOptions) => {
    clearTimeout(timer.current)
    nextId.current += 1
    setToast({ ...options, id: nextId.current })
    timer.current = setTimeout(() => setToast(null), options.durationMs ?? 4000)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* スクリーンリーダーにも読み上げる。下タブ(スマホ)に重ならないよう、持ち上げる */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-6"
      >
        {toast && (
          <div className="pointer-events-auto flex items-center gap-3 rounded bg-gray-900 px-4 py-2 text-gray-100 shadow-lg dark:bg-gray-100 dark:text-gray-900">
            <span>{toast.message}</span>
            {toast.actionLabel && (
              <button
                type="button"
                className="min-h-11 px-2 font-bold underline"
                onClick={() => {
                  toast.onAction?.()
                  close()
                }}
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}
