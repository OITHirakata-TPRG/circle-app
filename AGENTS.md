# 予定管理システム

Discordサーバー内のTRPGの予定を管理するWebサイト。Cloudflare Workers + Hono + D1 + React。
まず `docs/00-introduction.md` を読むこと。仕様は `docs/` が正。

## コマンド
- `pnpm dev` / `pnpm check` / `pnpm db:migrate:local` / `pnpm db:seed:local`

## 守るルール
- 入口(routes / interactions / cron)は薄く、本体は `services/`。
- SQLは `db/` にだけ書く。入力は必ずバインドする(IDの一覧は `json_each`)。
- 権限の判定は `services/permissions` だけ。他人の予定の更新は `/api/circle/*` だけ。
- 画面から `worker/` の実コードを読み込まない(`import type` のみ)。
- 日時は `shared/time.ts` のJST用の関数だけ。`getHours()` などは使わない。
- 秘密情報・ID・値をコミットしない。ログにトークンを出さない。
- 仕様を変えたら `docs/` も更新する。分からないことは推測せず、質問する。

## ブランチ
- `main` はリリース用、`develop` は開発の安定用。作業ブランチは `develop` から `種類/名前` で切り(例: `feature/add-end-table-command`)、PRで入れる。直接pushしない。

## 無料枠の制限(コードを書くとき)
- 1回の実行で、外部リクエスト50回、D1クエリ50回まで。ループの中で呼ばない。
- CPU時間は10msまで。重い処理を入れない。

## 触らない
- `worker-configuration.d.ts`(生成物)。
- 適用済みの `migrations/*.sql`(追加のみ)。

## Cloudflare固有の注意
- 機能や制限は変わりやすい。公式ドキュメントで確認してから書く。
