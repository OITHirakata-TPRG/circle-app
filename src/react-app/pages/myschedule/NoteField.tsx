import { useEffect, useRef, useState } from 'react'
import { NOTE_MAX_LENGTH, noteLength } from '../../../shared/schedule'

const SAVE_DELAY_MS = 1000

type Props = {
  /** 現在の保存値 */
  value: string | null
  label: string
  /** 空なら null で呼ぶ */
  onSave: (value: string | null) => void
}

/** メモの入力欄。入力欄から離れたとき、または、入力が止まって約1秒後に、保存する。50文字まで。 */
export function NoteField({ value, label, onSave }: Props) {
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

  const remaining = NOTE_MAX_LENGTH - noteLength(draft)
  return (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      <input
        type="text"
        value={draft}
        className="mt-1 min-h-11 w-full rounded border border-border bg-surface px-2 text-base"
        onFocus={() => {
          setFocused(true)
        }}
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
      <span className="text-muted" aria-live="off">
        残り {remaining} 文字
      </span>
    </label>
  )
}
