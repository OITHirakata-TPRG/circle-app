// 全画面の状態表示: 読み込み中、通信エラー、メンテナンス(docs/02-ui.md の8章)。

export function LoadingScreen() {
  return (
    <div
      className="mx-auto max-w-[1200px] animate-pulse space-y-4 p-6"
      role="status"
      aria-label="読み込み中"
    >
      <div className="h-8 w-1/3 rounded bg-border" />
      <div className="h-24 rounded bg-border" />
      <div className="h-24 rounded bg-border" />
    </div>
  )
}

export function ErrorScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-md space-y-4 p-6 text-center">
      <p>通信できませんでした。</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded bg-accent px-6 font-medium text-on-accent"
      >
        再試行
      </button>
    </div>
  )
}

export function MaintenanceScreen() {
  return (
    <div className="mx-auto max-w-md space-y-3 p-6">
      <h1 className="text-xl font-bold">現在、ご利用いただけません</h1>
      <p>
        システムの更新が必要なため、停止しています。
        管理者は、運用の手順書(08-operations.md)を参照してください。
      </p>
    </div>
  )
}
