import { NavLink, Outlet, useLocation } from 'react-router'
import { useMe } from '../../auth/context'
import { NotFoundPage } from '../NotFoundPage'

const TABS = [
  { to: '/circle', label: '管理トップ', end: true },
  { to: '/circle/members', label: 'メンバー' },
  { to: '/circle/logs', label: '操作ログ' },
  { to: '/circle/bots', label: 'ロール付与パネル', rolesBot: true },
]

/** `/circle/*` の共通部分。管理者以外には、存在しないページ(404)として扱う。 */
export function CircleLayout() {
  const me = useMe()
  const { pathname } = useLocation()
  if (!me.isAdmin) return <NotFoundPage />
  // ロール付与Botを使わない設定(DISABLE_BOT_ROLES=1)のときは、パネルの画面も、存在しないページ
  const { rolesBotEnabled } = me.config
  if (!rolesBotEnabled && pathname.startsWith('/circle/bots')) return <NotFoundPage />
  const tabs = TABS.filter((tab) => !tab.rolesBot || rolesBotEnabled)
  return (
    <div className="space-y-4">
      <nav aria-label="管理" className="flex flex-wrap gap-1 border-b border-border">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `flex min-h-11 items-center px-3 ${
                isActive ? 'border-b-2 border-accent font-bold text-accent' : 'text-muted'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}
