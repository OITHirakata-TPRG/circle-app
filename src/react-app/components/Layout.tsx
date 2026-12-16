import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { apiFetch } from '../api/client'
import { useAuth, useMe } from '../auth/context'
import { AdminAlertBanner } from './AdminAlertBanner'

type NavItem = { to: string; label: string; end?: boolean }

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'ホーム', end: true },
  { to: '/games', label: '卓' },
  { to: '/myschedule', label: '自分の予定' },
]

// 管理者にだけ出す
const ADMIN_NAV_ITEM: NavItem = { to: '/circle', label: '管理' }

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center px-3 ${isActive ? 'font-bold text-accent' : 'text-muted'}`

function UserMenu() {
  const me = useMe()
  const { reload } = useAuth()
  const navigate = useNavigate()

  async function logout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
    reload()
    void navigate('/login', { replace: true })
  }

  return (
    <details className="relative">
      <summary
        className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-2"
        aria-label="ユーザーメニュー"
      >
        <img src={me.user.avatarUrl} alt="" className="size-8 rounded-full" />
        <span className="hidden md:inline">{me.user.displayName}</span>
      </summary>
      <div className="absolute right-0 z-10 mt-1 min-w-48 rounded border border-border bg-surface p-2 shadow">
        <p className="px-2 py-1 text-sm text-muted md:hidden">{me.user.displayName}</p>
        <Link
          to="/settings"
          onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
          className="flex min-h-11 items-center rounded px-2 hover:bg-border"
        >
          ログイン設定
        </Link>
        <button
          type="button"
          onClick={() => void logout()}
          className="min-h-11 w-full rounded px-2 text-left hover:bg-border"
        >
          ログアウト
        </button>
      </div>
    </details>
  )
}

/** 下タブ(スマホ)を出すか。今は出さず、ナビはヘッダーに置く(コードは、戻せるように残す) */
const SHOW_BOTTOM_TABS = false

/** 下タブ(スマホ)。iPhoneなどのホームバーに重ならないよう、下に余白をとる。 */
function BottomTabs({ items }: { items: NavItem[] }) {
  return (
    <nav
      aria-label="メイン(下タブ)"
      className="fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}

/**
 * ヘッダー(ナビも入る。スクロールしても、上に追従する)。ページの本体は共通。
 * スマホは、タイトルとユーザーメニューの下の段に、ナビを置く(PCは、1段)。切り替えは、CSSのブレークポイント(md)で行う。
 */
export function Layout() {
  const me = useMe()
  const items = me.isAdmin ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS
  return (
    <div className="flex min-h-screen flex-col">
      {me.adminAlert && <AdminAlertBanner alert={me.adminAlert} />}
      <header className="sticky top-0 z-30 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between px-4">
          <span className="py-2 text-lg font-bold md:mr-4">
            <Link to="/">予定管理</Link>
          </span>
          <nav
            aria-label="メイン"
            className="order-3 flex w-full justify-around border-t border-border md:order-none md:mr-auto md:w-auto md:justify-start md:border-t-0"
          >
            {items.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <UserMenu />
        </div>
      </header>

      <main
        className={`mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 ${SHOW_BOTTOM_TABS ? 'pb-24 md:pb-6' : ''}`}
      >
        <Outlet />
      </main>

      {SHOW_BOTTOM_TABS && <BottomTabs items={items} />}
    </div>
  )
}
