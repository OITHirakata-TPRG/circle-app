import { useEffect, useRef, type ReactNode } from 'react'

type Props = {
  title: string
  /** Esc、または、閉じるボタンで呼ばれる */
  onClose: () => void
  children: ReactNode
}

/**
 * モーダル(docs/02-ui.md の5章)。スマホでは画面いっぱいのシート、PCでは中央のモーダル。
 * 標準の `<dialog>` を使うので、フォーカスの閉じ込めと Esc での終了は、ブラウザが行う。
 * 開閉は、URLなどの状態で決め(表示している間だけ描画する)、ブラウザの「戻る」でも閉じられる。
 */
export function Dialog({ title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    // 閉じる処理は書かない: 描画をやめれば、要素ごと消える。
    // (開発時のStrictModeで、後始末から `close()` を呼ぶと、非同期の `close` イベントで、すぐに閉じてしまう)
    if (!dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={() => onCloseRef.current()}
      className="m-0 h-full max-h-none w-full max-w-none bg-surface p-0 text-text backdrop:bg-black/50 md:m-auto md:h-auto md:max-h-[90vh] md:max-w-xl md:rounded"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-lg font-bold">{title}</h2>
        <button
          type="button"
          aria-label="閉じる"
          className="min-h-11 min-w-11 text-xl"
          onClick={() => ref.current?.close()}
        >
          ×
        </button>
      </div>
      <div className="p-4">{children}</div>
    </dialog>
  )
}
