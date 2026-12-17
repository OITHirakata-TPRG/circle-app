import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { apiFetch } from '../api/client'
import { messageOf } from '../api/messages'
import { useMe } from '../auth/context'
import type { NoticeResult } from '../../shared/types'
import { useToast } from '../components/toast-context'
import { ThreadPicker } from '../components/ThreadPicker'
import { UserPicker } from '../components/UserPicker'

const NAME_MAX = 50

/** 卓の作成(`/games/new`)。作成した人は、自動でGM・メンバーになる。通知先は、あとからでも設定できる。 */
export function GameNewPage() {
  const me = useMe()
  const navigate = useNavigate()
  const toast = useToast()
  const [name, setName] = useState('')
  const [members, setMembers] = useState<string[]>([me.user.id])
  const [notifyChannelId, setNotifyChannelId] = useState<string | null>(null)
  const [notice, setNotice] = useState(true)
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length >= 1 && [...name].length <= NAME_MAX

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      const result = await apiFetch<{ id: string; notice: NoticeResult }>('/api/games', {
        method: 'POST',
        body: { name: name.trim(), memberIds: members, notifyChannelId, notice },
      })
      // 投稿に失敗しても、卓は作成されている(詳細へ移したうえで、知らせる)
      if (result.notice === 'failed') {
        toast({
          message:
            '卓は作成しましたが、通知先への投稿に失敗しました。必要なら、手動でお知らせください',
          durationMs: 8000,
        })
      }
      navigate(`/games/${result.id}`)
    } catch (error) {
      toast({ message: messageOf(error) })
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-6">
      <h1 className="text-xl font-bold">卓を作る</h1>
      <div className="space-y-1">
        <label htmlFor="game-name" className="block font-bold">
          名前
        </label>
        <input
          id="game-name"
          type="text"
          required
          value={name}
          className="min-h-11 w-full rounded border border-border bg-surface px-2"
          onChange={(event) => setName([...event.target.value].slice(0, NAME_MAX).join(''))}
        />
        <p className="text-sm text-muted">残り {NAME_MAX - [...name].length} 文字</p>
      </div>
      <UserPicker label="メンバー" value={members} onChange={setMembers} fixedIds={[me.user.id]} />
      <p className="text-sm text-muted">作成した人が、GMになります。</p>
      <ThreadPicker value={notifyChannelId} onChange={setNotifyChannelId} />
      {notifyChannelId && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={notice}
            onChange={(event) => setNotice(event.target.checked)}
          />
          作成したことを、通知先に投稿する
        </label>
      )}
      <button
        type="submit"
        disabled={!valid || busy}
        className="min-h-11 rounded bg-accent px-6 font-medium text-on-accent disabled:opacity-50"
      >
        作成する
      </button>
    </form>
  )
}
