import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { PanelRole, RolePanelDetail, RolePanelInput } from '../../../shared/types'
import { apiFetch } from '../../api/client'
import { messageOf } from '../../api/messages'
import { useApi } from '../../api/useApi'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ErrorScreen, LoadingScreen } from '../../components/Screens'
import { useToast } from '../../components/toast-context'
import { NotFoundPage } from '../NotFoundPage'

const MAX_ITEMS = 25
const LABEL_MAX = 80
const CONTENT_MAX = 2000

type Draft = {
  key: number
  roleId: string
  label: string
  emojiName: string
  emojiId: string
  emojiAnimated: boolean
}

type Options = {
  roles: PanelRole[]
  emojis: { id: string; name: string; animated: boolean }[]
  channels: { id: string; name: string }[]
}

// 並べ替え・削除でも、入力欄が取り違えられないよう、ボタンごとに、変わらない鍵を付ける
let draftKey = 0
const nextKey = () => ++draftKey

const field = 'min-h-11 w-full rounded border border-border bg-surface px-2'

/** パネルの編集(`/circle/bots/:id`、新規は `/circle/bots/new`)。 */
export function RolePanelEditPage() {
  const { id } = useParams()
  const roles = useApi<{ items: PanelRole[] }>('/api/circle/discord/roles')
  const emojis = useApi<{ items: Options['emojis'] }>('/api/circle/discord/emojis')
  const channels = useApi<{ items: Options['channels'] }>('/api/circle/discord/channels')

  const states = [roles.state, emojis.state, channels.state]
  if (states.some((state) => state.status === 'error')) {
    return (
      <ErrorScreen
        onRetry={() => {
          roles.reload()
          emojis.reload()
          channels.reload()
        }}
      />
    )
  }
  if (
    roles.state.status !== 'ready' ||
    emojis.state.status !== 'ready' ||
    channels.state.status !== 'ready'
  ) {
    return <LoadingScreen />
  }
  const options: Options = {
    roles: roles.state.data.items,
    emojis: emojis.state.data.items,
    channels: channels.state.data.items,
  }
  return id === undefined ? (
    <Editor key="new" initial={null} options={options} />
  ) : (
    <ExistingPanel key={id} id={id} options={options} />
  )
}

function ExistingPanel({ id, options }: { id: string; options: Options }) {
  const panel = useApi<RolePanelDetail>(`/api/circle/role-panels/${id}`)
  if (panel.state.status === 'loading') return <LoadingScreen />
  if (panel.state.status === 'error') {
    return panel.state.httpStatus === 404 ? (
      <NotFoundPage />
    ) : (
      <ErrorScreen onRetry={panel.reload} />
    )
  }
  return <Editor initial={panel.state.data} options={options} />
}

function toDrafts(panel: RolePanelDetail | null, next: () => number): Draft[] {
  return (panel?.items ?? []).map((item) => ({
    key: next(),
    roleId: item.roleId,
    label: item.label ?? '',
    emojiName: item.emojiName ?? '',
    emojiId: item.emojiId ?? '',
    emojiAnimated: item.emojiAnimated,
  }))
}

function Editor({ initial, options }: { initial: RolePanelDetail | null; options: Options }) {
  const navigate = useNavigate()
  const toast = useToast()
  const [saved, setSaved] = useState(initial)
  const [channelId, setChannelId] = useState(initial?.channelId ?? options.channels[0]?.id ?? '')
  const [content, setContent] = useState(initial?.content ?? '')
  const [items, setItems] = useState<Draft[]>(() => toDrafts(initial, nextKey))
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const roleName = (roleId: string) => options.roles.find((role) => role.id === roleId)?.name
  const itemsValid = items.every(
    (item) =>
      item.roleId !== '' &&
      (item.label.trim() !== '' || item.emojiName.trim() !== '') &&
      [...item.label].length <= LABEL_MAX,
  )
  const duplicated = new Set(items.map((item) => item.roleId)).size !== items.length
  const valid =
    channelId !== '' &&
    content.trim().length >= 1 &&
    content.length <= CONTENT_MAX &&
    itemsValid &&
    !duplicated

  function update(key: number, patch: Partial<Draft>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))
  }

  function move(index: number, delta: -1 | 1) {
    setItems((current) => {
      const target = index + delta
      if (target < 0 || target >= current.length) return current
      const copy = [...current]
      const [moved] = copy.splice(index, 1)
      copy.splice(target, 0, moved!)
      return copy
    })
  }

  function body(): RolePanelInput {
    return {
      channelId,
      content: content.trim(),
      items: items.map((item) => ({
        roleId: item.roleId,
        label: item.label.trim() || null,
        emojiName: item.emojiName.trim() || null,
        emojiId: item.emojiId || null,
        emojiAnimated: item.emojiId ? item.emojiAnimated : false,
      })),
    }
  }

  /** 保存する。成功したら、保存後のパネルを返す。 */
  async function save(): Promise<RolePanelDetail | null> {
    try {
      const result = saved
        ? await apiFetch<RolePanelDetail>(`/api/circle/role-panels/${saved.id}`, {
            method: 'PATCH',
            body: body(),
          })
        : await apiFetch<RolePanelDetail>('/api/circle/role-panels', {
            method: 'POST',
            body: body(),
          })
      setSaved(result)
      return result
    } catch (error) {
      toast({ message: messageOf(error) })
      return null
    }
  }

  async function onSave() {
    if (busy || !valid) return
    setBusy(true)
    const result = await save()
    setBusy(false)
    if (!result) return
    toast({ message: '保存しました(Discordには、送信するまで反映されません)' })
    if (!saved) void navigate(`/circle/bots/${result.id}`, { replace: true })
  }

  async function onSend() {
    if (busy || !valid) return
    setBusy(true)
    const result = await save()
    if (result) {
      try {
        const sent = await apiFetch<RolePanelDetail>(`/api/circle/role-panels/${result.id}/send`, {
          method: 'POST',
        })
        setSaved(sent)
        toast({
          message: result.messageId ? 'Discordのメッセージを更新しました' : 'Discordへ送信しました',
        })
        if (!saved) void navigate(`/circle/bots/${result.id}`, { replace: true })
      } catch (error) {
        toast({ message: messageOf(error) })
      }
    }
    setBusy(false)
  }

  async function onDelete() {
    if (!saved) return
    setBusy(true)
    try {
      const result = await apiFetch<{ messageDeleted: boolean | null }>(
        `/api/circle/role-panels/${saved.id}`,
        { method: 'DELETE' },
      )
      toast({
        message:
          result.messageDeleted === false
            ? 'パネルを削除しました。Discordのメッセージは削除できませんでした(手動で削除してください)'
            : 'パネルを削除しました',
        durationMs: 8000,
      })
      void navigate('/circle/bots', { replace: true })
    } catch (error) {
      toast({ message: messageOf(error) })
      setBusy(false)
      setConfirmDelete(false)
    }
  }

  return (
    <section className="space-y-4">
      <p>
        <Link to="/circle/bots" className="inline-flex min-h-11 items-center text-accent underline">
          ← パネルの一覧
        </Link>
      </p>
      <h1 className="text-xl font-bold">{saved ? 'パネルの編集' : 'パネルの新規作成'}</h1>
      <p className="text-sm text-muted">
        {saved?.messageId
          ? 'Discordに送信済みです。内容を変えたら、「Discordへ送信」で、メッセージを更新します。'
          : 'まだDiscordに送信していません。'}
      </p>

      <label className="block">
        送信先のチャンネル
        <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className={field}>
          {options.channels.map((channel) => (
            <option key={channel.id} value={channel.id}>
              #{channel.name}
            </option>
          ))}
          {!options.channels.some((channel) => channel.id === channelId) && channelId && (
            <option value={channelId}>(不明なチャンネル)</option>
          )}
        </select>
      </label>
      {saved?.messageId && saved.channelId !== channelId && (
        <p className="text-sm text-danger">
          チャンネルを変えると、次の送信で、新しく投稿します(前のメッセージは、手動で削除してください)。
        </p>
      )}

      <label className="block">
        メッセージの本文({content.length}/{CONTENT_MAX})
        <textarea
          value={content}
          maxLength={CONTENT_MAX}
          rows={3}
          onChange={(e) => setContent(e.target.value)}
          className="w-full rounded border border-border bg-surface px-2 py-1"
        />
      </label>

      <fieldset className="space-y-2">
        <legend className="font-bold">
          ボタン({items.length}/{MAX_ITEMS})
        </legend>
        {items.map((item, index) => (
          <div key={item.key} className="space-y-2 rounded border border-border bg-surface p-3">
            <div className="grid gap-2 md:grid-cols-2">
              <label className="block">
                ロール
                <select
                  value={item.roleId}
                  onChange={(e) => update(item.key, { roleId: e.target.value })}
                  className={field}
                >
                  <option value="">選んでください</option>
                  {options.roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                  {item.roleId && !roleName(item.roleId) && (
                    <option value={item.roleId}>(使えないロール)</option>
                  )}
                </select>
              </label>
              <label className="block">
                文字({[...item.label].length}/{LABEL_MAX})
                <input
                  value={item.label}
                  onChange={(e) => update(item.key, { label: e.target.value })}
                  className={field}
                />
              </label>
              <label className="block">
                絵文字の利用
                <select
                  value={item.emojiId}
                  onChange={(e) => {
                    const emoji = options.emojis.find((entry) => entry.id === e.target.value)
                    update(
                      item.key,
                      emoji
                        ? {
                            emojiId: emoji.id,
                            emojiName: emoji.name,
                            emojiAnimated: emoji.animated,
                          }
                        : { emojiId: '', emojiName: '', emojiAnimated: false },
                    )
                  }}
                  className={field}
                >
                  <option value="">なし、またはUnicodeの絵文字</option>
                  {options.emojis.map((emoji) => (
                    <option key={emoji.id} value={emoji.id}>
                      :{emoji.name}:
                    </option>
                  ))}
                </select>
              </label>
              {!item.emojiId && (
                <label className="block">
                  Unicodeの絵文字(例: 🎲) : 絵文字の取得は
                  <a
                    className="text-blue-500 hover:underline"
                    href="https://emojipedia.org/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    こちら
                  </a>
                  <input
                    value={item.emojiName}
                    maxLength={16}
                    onChange={(e) => update(item.key, { emojiName: e.target.value })}
                    className={field}
                  />
                </label>
              )}
            </div>
            {item.label.trim() === '' && item.emojiName.trim() === '' && (
              <p className="text-sm text-danger">文字か絵文字の、どちらかが必要です。</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                aria-label={`${index + 1}番目のボタンを上へ`}
                className="min-h-11 min-w-11 rounded border border-border disabled:opacity-40"
              >
                ↑
              </button>
              <button
                type="button"
                disabled={index === items.length - 1}
                onClick={() => move(index, 1)}
                aria-label={`${index + 1}番目のボタンを下へ`}
                className="min-h-11 min-w-11 rounded border border-border disabled:opacity-40"
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => setItems((current) => current.filter((e) => e.key !== item.key))}
                className="min-h-11 rounded border border-danger px-4 text-danger"
              >
                削除
              </button>
            </div>
          </div>
        ))}
        {duplicated && (
          <p className="text-sm text-danger">同じロールを、複数のボタンに使えません。</p>
        )}
        <button
          type="button"
          disabled={items.length >= MAX_ITEMS}
          onClick={() =>
            setItems((current) => [
              ...current,
              {
                key: nextKey(),
                roleId: '',
                label: '',
                emojiName: '',
                emojiId: '',
                emojiAnimated: false,
              },
            ])
          }
          className="min-h-11 rounded border border-border px-4 disabled:opacity-50"
        >
          ボタンを追加
        </button>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !valid}
          onClick={() => void onSave()}
          className="min-h-11 rounded border border-border px-6 disabled:opacity-50"
        >
          保存
        </button>
        <button
          type="button"
          disabled={busy || !valid}
          onClick={() => void onSend()}
          className="min-h-11 rounded bg-accent px-6 font-bold text-on-accent disabled:opacity-50"
        >
          {saved?.messageId ? '保存して、Discordのメッセージを更新' : '保存して、Discordへ送信'}
        </button>
        {saved && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
            className="min-h-11 rounded border border-danger px-6 text-danger"
          >
            削除
          </button>
        )}
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title="パネルの削除"
          message={
            saved?.messageId
              ? 'パネルを削除します。Discordに送信したメッセージも、削除します。よろしいですか?'
              : 'パネルを削除します。よろしいですか?'
          }
          confirmLabel="削除する"
          busy={busy}
          onConfirm={() => void onDelete()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </section>
  )
}
