import { useState } from 'react'
import type { UserSummary } from '../../shared/types'

/** アイコン。読み込めないときは、頭文字の円。 */
export function Avatar({ user, size = 28 }: { user: UserSummary; size?: number }) {
  const [failed, setFailed] = useState(false)
  const style = { width: size, height: size }
  if (failed) {
    return (
      <span
        aria-hidden="true"
        style={style}
        className="inline-flex shrink-0 items-center justify-center rounded-full bg-border text-sm"
      >
        {[...user.displayName][0] ?? '?'}
      </span>
    )
  }
  return (
    <img
      src={user.avatarUrl}
      alt=""
      style={style}
      className="shrink-0 rounded-full"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}
