// 予定の状態ボタン(×△○◎、×○)。選択中、未選択、ロックの3つの見た目(docs/02-ui.md の3.2)。
// 色は、記号と一緒に使う(色だけで区別しない)。選択中は、塗りつぶしと太字で、形でも区別できる。

export type StatusTone = 'ng' | 'sankaku' | 'ok' | 'both'

// Tailwindが、クラス名を見つけられるよう、完全な文字列で書く
const UNSELECTED: Record<StatusTone, string> = {
  ng: 'text-red-700 dark:text-red-400',
  sankaku: 'text-yellow-700 dark:text-yellow-400',
  ok: 'text-green-700 dark:text-green-400',
  both: 'text-blue-700 dark:text-blue-400',
}
const SELECTED: Record<StatusTone, string> = {
  ng: 'bg-red-400',
  sankaku: 'bg-yellow-400',
  ok: 'bg-green-400',
  both: 'bg-blue-400',
}

type Props = {
  label: string
  tone: StatusTone
  selected: boolean
  /** 予定のある枠(ロック)など。押せない */
  disabled?: boolean
  ariaLabel: string
  onClick: () => void
}

export function StatusButton({
  label,
  tone,
  selected,
  disabled = false,
  ariaLabel,
  onClick,
}: Props) {
  const look = disabled
    ? 'cursor-not-allowed border-border bg-gray-200 text-gray-400 dark:bg-gray-700 dark:text-gray-500'
    : selected
      ? `border-transparent font-bold text-gray-900 ${SELECTED[tone]}`
      : `border-border bg-surface ${UNSELECTED[tone]}`
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 min-w-11 rounded border px-2 text-lg ${look}`}
    >
      {label}
    </button>
  )
}
