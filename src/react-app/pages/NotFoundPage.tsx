import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-bold">ページが見つかりません</h1>
      <Link to="/" className="inline-flex min-h-11 items-center text-accent underline">
        ホームへ
      </Link>
    </section>
  )
}
