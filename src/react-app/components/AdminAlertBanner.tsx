import { Link } from 'react-router'
import type { AdminAlert } from '../../shared/types'

/**
 * Node.jsのサポート期限(EOL)の警告(docs/01-functional.md の9.3)。管理者にだけ、全ページの上部に出す。
 * 閉じられない。色だけでなく、文言でも、段階を区別する。
 */
export function AdminAlertBanner({ alert }: { alert: AdminAlert }) {
  const { level, major, eolDate, daysLeft, enforced } = alert.nodeEol
  const name = `Node.js ${major ?? ''}`.trim()
  const stop = enforced ? '期限の翌日から、サイトが停止します' : ''

  let text: string
  if (level === 'expired') {
    text = `【期限切れ】${name} のサポートは ${eolDate} に終了しました。早急に更新してください。`
  } else if (daysLeft === 0) {
    text = `【本日が期限】${name} のサポートは、今日(${eolDate})で終了します。${stop ? '明日から、サイトが停止します。' : ''}今日中に更新してください。`
  } else {
    const prefix = level === 'critical' ? '【強い警告】' : '【注意】'
    text = `${prefix}${name} のサポートは ${eolDate} に終了します(あと${daysLeft}日)。更新してください。${stop ? `${stop}。` : ''}`
  }

  const tone =
    level === 'expired'
      ? 'bg-danger text-on-accent'
      : level === 'critical'
        ? 'border-b-4 border-danger bg-warn-bg font-bold'
        : 'bg-warn-bg'
  return (
    <div role="alert" className={`px-4 py-2 text-center text-sm ${tone}`}>
      {text}{' '}
      <Link to="/circle" className="underline">
        管理トップ
      </Link>
    </div>
  )
}
