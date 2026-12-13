import { useMe } from '../auth/context'

// ホームの中身(次の予定、記入状況、カレンダー)は、段階②・③で実装する
export function HomePage() {
  const me = useMe()
  return (
    <section>
      <h1 className="text-xl font-bold">ホーム</h1>
      <p className="mt-2 text-muted">{me.user.displayName} さん、こんにちは。</p>
    </section>
  )
}
