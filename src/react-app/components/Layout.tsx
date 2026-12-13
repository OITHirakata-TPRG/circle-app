import { NavLink, Outlet, useNavigate } from 'react-router'
import { apiFetch } from '../api/client'
import { useAuth, useMe } from '../auth/context'

type NavItem = { to: string; label: string; end?: boolean }

// 段階が進むたびに、項目を足す(卓、管理者だけの「管理」)
const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'ホーム', end: true },
  { to: '/games', label: '卓' },
  { to: '/myschedule', label: '自分の予定' },
]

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

/** ヘッダー(PCはナビも入る)と、下タブ(スマホ)。ページの本体は共通。切り替えは、CSSのブレークポイント(md)で行う。 */
export function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between px-4">
          <div className="flex items-center gap-4">
            <span className="py-2 text-lg font-bold">予定管理</span>
            <nav aria-label="メイン" className="hidden md:flex">
              {NAV_ITEMS.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <UserMenu />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 pb-24 md:pb-6">
        <Outlet />
      </main>

      {/* iPhoneなどのホームバーに重ならないよう、下に余白をとる */}
      <nav
        aria-label="メイン(下タブ)"
        className="fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV_ITEMS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
