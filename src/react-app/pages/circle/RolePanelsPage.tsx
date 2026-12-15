import { Link } from 'react-router'
import type { RolePanelListItem } from '../../../shared/types'
import { useApi } from '../../api/useApi'
import { ErrorScreen, LoadingScreen } from '../../components/Screens'

/** ロール付与パネルの一覧(`/circle/bots`)。docs/02-ui.md の6.11。 */
export function RolePanelsPage() {
  const panels = useApi<{ items: RolePanelListItem[] }>('/api/circle/role-panels')
  const channels = useApi<{ items: { id: string; name: string }[] }>('/api/circle/discord/channels')

  if (panels.state.status === 'loading') return <LoadingScreen />
  if (panels.state.status === 'error') return <ErrorScreen onRetry={panels.reload} />

  const names = new Map(
    channels.state.status === 'ready' ? channels.state.data.items.map((c) => [c.id, c.name]) : [],
  )

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">ロール付与パネル</h1>
        <Link
          to="/circle/bots/new"
          className="inline-flex min-h-11 items-center rounded bg-accent px-4 font-bold text-on-accent"
        >
          新規作成
        </Link>
      </div>
      {panels.state.data.items.length === 0 ? (
        <p className="text-muted">パネルがありません。</p>
      ) : (
        <ul className="divide-y divide-border rounded border border-border bg-surface">
          {panels.state.data.items.map((panel) => (
            <li key={panel.id}>
              <Link to={`/circle/bots/${panel.id}`} className="block px-3 py-2 hover:bg-border">
                <p className="truncate font-medium">{panel.content}</p>
                <p className="text-sm text-muted">
                  #{names.get(panel.channelId) ?? panel.channelId} / ボタン {panel.itemCount}個 /{' '}
                  {panel.messageId ? '送信済み' : '未送信'}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
