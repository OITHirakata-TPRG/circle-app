import { Dialog } from './Dialog'

type Props = {
  title: string
  message: string
  confirmLabel: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** 取り返しのつかない操作の前の確認(卓の削除、回の取消など)。 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  busy = false,
  onConfirm,
  onCancel,
}: Props) {
  return (
    <Dialog title={title} onClose={onCancel}>
      <p>{message}</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="min-h-11 rounded border border-border px-4"
          onClick={onCancel}
        >
          やめる
        </button>
        <button
          type="button"
          disabled={busy}
          className="min-h-11 rounded bg-danger px-4 font-bold text-on-accent disabled:opacity-50"
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  )
}
