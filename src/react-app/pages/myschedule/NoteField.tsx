import { useEffect, useRef, useState } from 'react'
import { NOTE_MAX_LENGTH } from '../../../shared/schedule'

const SAVE_DELAY_MS = 1000

type Props = {
  /** 現在の保存値 */
  value: string | null
  label: string
  className?: string
  /** 予定のある枠のとき、メモの代わりに表示する文言。入力はできない */
  lockedText?: string | null
  /** 空なら null で呼ぶ */
  onSave: (value: string | null) => void
}

/** メモの入力欄。入力欄から離れたとき、または、入力が止まって約1秒後に、保存する。50文字まで。 */
export function NoteField({ value, label, className, lockedText, onSave }: Props) {
  const [draft, setDraft] = useState(value ?? '')
  const [focused, setFocused] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef({ draft, value, onSave })
  useEffect(() => {
    latest.current = { draft, value, onSave }
  })

  // 保存値が変わったとき(サーバーの応答、元に戻したとき)は、入力中でなければ、それに合わせる
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (!focused) setDraft(value ?? '')
  }

  function save(text: string) {
    clearTimeout(timer.current)
    const trimmed = text.trim()
    const next = trimmed === '' ? null : trimmed
    if (next !== latest.current.value) latest.current.onSave(next)
  }

  // 画面を離れるときに、保存し忘れない
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      const { draft: text, value: saved, onSave: save } = latest.current
      const trimmed = text.trim()
      if ((trimmed === '' ? null : trimmed) !== saved) save(trimmed === '' ? null : trimmed)
    },
    [],
  )

  return (
    <div className={className}>
      <input
        type="text"
        aria-label={label}
        placeholder="メモ"
        value={lockedText ?? draft}
        readOnly={Boolean(lockedText)}
        className={`min-h-11 w-full rounded border border-border px-2 text-base ${lockedText ? 'cursor-not-allowed bg-black/[0.05] text-muted dark:bg-white/[0.06]' : 'bg-surface'}`}
        onFocus={() => setFocused(true)}
        onChange={(event) => {
          // 50文字(絵文字も1文字)で止める
          const next = [...event.target.value].slice(0, NOTE_MAX_LENGTH).join('')
          setDraft(next)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => save(next), SAVE_DELAY_MS)
        }}
        onBlur={() => {
          setFocused(false)
          save(draft)
        }}
      />
    </div>
  )
}
