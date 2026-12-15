# circle-app(予定管理システム)

Discordサーバー(TRPGのコミュニティ)の予定を管理するWebサイトです。

- Discordでログインし、自分の空いている日(昼・夜)を入力する
- 卓(グループ)ごとに、メンバー全員の空き状況を見て、日程を決める(決めた予定は「回」として登録する)
- 登録した予定は、卓のDiscordスレッドに通知される
- Discordのコマンド(`/table`、`/add` など)でも、予定の確認や登録ができる(ロール付与とダイスのBotもある)
- 管理者は、管理画面で、メンバーの同期や操作ログを扱う

規模は、利用者が約50〜75人で、**Cloudflareの無料枠だけ**で動くように作っています。

## 技術構成

| 領域 | 採用 |
|---|---|
| 実行環境 | Cloudflare Workers(画面の静的ファイルも同じWorker) |
| データベース | Cloudflare D1(SQLite) |
| サーバー | Hono + TypeScript |
| 画面 | React + React Router + Vite + Tailwind CSS |
| ログイン / Bot | Discord OAuth2 / HTTP Interactions(3つ)、ダイスは BCDice |
| 定期処理 | Cron(同期、通知) |

## Discord Bot

Discordのアプリ(Bot)は3つあります。すべて、Webサイトと同じWorkerが、HTTP Interactionsで受けます(常時接続は不要)。

| Bot | 内容 | 無効にする変数 |
|---|---|---|
| 予定管理Bot | `/table`、`/add`、`/remove`、`/end-table`、`/help`。ログインと通知にも使う | (必須。無効にできない) |
| ロール付与Bot | 管理画面で作った「パネル」のボタンで、ロールを付与・解除する | `DISABLE_BOT_ROLES=1` |
| ダイスBot | `/dice`、`/d`、`/setdice`、`/info`、`/help`(BCDice) | `DISABLE_BOT_DICE=1` |

- ロール付与Bot・ダイスBotは、**使わなくても動きます**。Cloudflareの変数(ローカルは `.dev.vars`)に、上の変数を `1` で設定してください。そのBotの `/interactions/*` は404になり、アプリ・公開鍵・トークンの設定が不要になります。
- `DISABLE_BOT_ROLES=1` では、管理画面の「ロール付与パネル」も使えなくなります。`DISABLE_BOT_DICE=1` では、`pnpm commands:register` が、ダイスBotを登録しません(`TARGET=prod` のときは、`.prod.vars` にも同じ値を書きます)。
- 未設定なら、どちらも「使う」です。Discordのアプリの作り方は `docs/05-bots.md` の9章、変数の一覧は `docs/06-internals.md` の3.2です。

## 始め方

必要なもの: Node.js 26(`.node-version`)、pnpm(`package.json` の `packageManager`)、Git。

```bash
git clone <このリポジトリのURL> circle-app && cd circle-app
pnpm install
cp .dev.vars.example .dev.vars   # 開発用ログインとDiscordのモックが有効な状態
pnpm db:migrate:local            # ローカルのD1に、テーブルを作る
pnpm db:seed:local               # 初期データを入れる
pnpm dev                         # http://localhost:5173
```

**開発用ログイン**と**Discordのモック**があるので、Cloudflareのアカウントや、Discordのアプリがなくても、画面を触れます(`docs/07-development.md` の4章)。

### Dev Containerで開く

VS Codeの「Dev Containers」拡張で、フォルダを開き直して「コンテナーで再度開く」を選ぶと、上の手順が自動で行われます。そのあと、`pnpm dev` を実行してください。Windowsでは、「Clone Repository in Container Volume」を使うと、速く動きます(`docs/07-development.md` の14章)。

## よく使うコマンド

| コマンド | 内容 |
|---|---|
| `pnpm dev` | 開発サーバー(画面とWorkerを同時に動かす) |
| `pnpm check` | 型チェック、lint、整形の確認、テスト、ビルドの検査(CIと同じ) |
| `pnpm test` | テスト |
| `pnpm db:migrate:local` / `pnpm db:seed:local` | ローカルのD1の準備 |

ほかのスクリプトと、デプロイの手順は、`docs/07-development.md` にあります。

## 文書

仕様は `docs/` が正です。最初に、`docs/00-introduction.md` を読んでください。

| 読む人 | 順序 |
|---|---|
| 利用者・管理者 | `01-functional.md` → `08-operations.md` |
| 実装を始める人 | `00` → `01` → `02` → `03` → `04` → `05` → `06` → `07`(必要に応じて `09`) |
| 保守を引き継ぐ人 | `00` → `08` → `07` → `09` |

AIコーディングツールへの指示は、`AGENTS.md` にあります。

## 開発への参加

- 作業のブランチは、`develop` から `種類/名前`(例: `feature/add-end-table-command`)で作り、**`develop` へのPR**で入れます。`main` はリリース用です。
- PRの前に、`pnpm check` を通してください。仕様を変えるときは、同じPRで `docs/` も更新します。
- **秘密情報・ID・トークンは、コミットしない**でください(設定は、Cloudflareのダッシュボードで管理します)。
- 詳しくは、`docs/07-development.md` の6章です。

## ライセンス

オープンソースではありません。**閲覧、GitHub上でのフォーク、開発・検証・学習のためのローカルでの実行**だけが許可されています。実際の運用、複製・再配布、機械学習への利用には、著作権者の許可が必要です。詳しくは [LICENSE](./LICENSE) を参照してください。
