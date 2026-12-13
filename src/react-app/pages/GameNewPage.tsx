import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { apiFetch } from '../api/client'
import { messageOf } from '../api/messages'
import { useMe } from '../auth/context'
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
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length >= 1 && [...name].length <= NAME_MAX

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      const { id } = await apiFetch<{ id: string }>('/api/games', {
        method: 'POST',
        body: { name: name.trim(), memberIds: members, notifyChannelId },
      })
      navigate(`/games/${id}`)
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
