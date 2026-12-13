<!-- リリースのPR: base は `main`、compare は `develop` -->

## リリースの内容
<!-- 含まれる主な変更(PRの一覧でもよい) -->
-

## マージ前の確認(`main` へのマージ = 本番へのデプロイ)
- [ ] `develop` のCIが通っている(`pnpm check`)
- [ ] マージコミットでマージする(履歴を、そのまま残す)

## スキーマの変更
- [ ] なし
- [ ] あり: マージの**前に**、管理者が `pnpm db:backup` を取り、`pnpm db:migrate:prod` を適用する

## Discordのコマンドの変更
- [ ] なし
- [ ] あり: デプロイのあとに、`TARGET=prod pnpm commands:register` を実行する

## 環境変数・シークレットの追加
- [ ] なし
- [ ] あり: ダッシュボードで設定した(`docs/06-internals.md` の3.2も更新した)

## デプロイ後の確認
- [ ] 変数が残っている(`keep_vars: true`)
- [ ] ログイン、主な画面の動作、Workers Logsに想定外のエラーがない
