# 07. 開発手順

| 項目 | 内容 |
|---|---|
| 目的 | 開発の環境、手順、規約、デプロイの方法を定める |
| 対象読者 | 開発者(主に作者)、保守を引き継ぐ人、AIコーディングツール |
| 前提 | 構成は `06-internals.md`、運用は `08-operations.md` |
| 最終更新 | 2026-12-12 |
| 版 | 2026-12-12 |

**ラベル凡例**: 【要確認】導入時・実装時などに、確認が必要 / 【将来】今回は実装しない

---

## 1. 対応する環境

| 環境 | 扱い |
|---|---|
| **Linux / WSL2 + VS Code** | **標準**(作者と同じ環境) |
| Windowsネイティブ + VS Code | 標準ではない。サブ機での動作確認は可。CIにWindowsのジョブは作らない |
| macOS | 動く想定(未検証) |
| Dev Container | 対応(`.devcontainer/`。14章)。保守を引き継ぐ人向け |

- WSL2で開発するときは、**リポジトリを、WSL側のファイルシステム(`~/` の下)に置く**。Windows側(`/mnt/c/` の下)に置くと、動作が遅くなったり、ファイルの変更が検知されなかったりする。VS Codeは、「Remote - WSL」で開く。
- 行き来する場合(LinuxとWindowsのサブ機)のために、次のルール(5章)だけは、守る。

---

## 2. 前提のツールとアカウント

| 項目 | 内容 |
|---|---|
| Node.js | **LTSだけ**を使う。バージョンは、`.node-version` に**メジャーだけ**(例: `26`)を書いて固定する(パッチは、CIとビルドで、そのメジャーの最新が使われる)。更新の方針は、`08-operations.md` の8章 |
| pnpm | バージョンは、`package.json` の `packageManager` で固定する |
| Git | |
| VS Code | 拡張: ESLint、Prettier、Tailwind CSS IntelliSense、EditorConfig(`.vscode/extensions.json` で推奨) |
| Cloudflareのアカウント | 開発用のWorkerを作る人は、**自分の無料アカウント**を使う(本番のアカウントは、共有しない) |
| Discord | 開発用のアプリケーション(3つ)と、テスト用のサーバー(9章) |

---

## 3. プロジェクトの作成と、初回のセットアップ

### 3.0 プロジェクトの新規作成(最初の1回だけ)
Cloudflare公式の**Vite React Template**(React + Hono + Cloudflare Viteプラグイン)から作り、仕様書の構成に直す。テンプレートは、**ディレクトリが、すでに `src/react-app/` と `src/worker/`** で、仕様書(`06-internals.md` の2.1)とほぼ同じ。**テンプレートの中身は、変わることがある**ので、作成後に、生成されたファイルを確認する 【要確認】。

**1. 前提を入れる**: Node.jsのLTS、pnpm(2章)。

**2. テンプレートから作る**
```bash
pnpm create cloudflare@latest <フォルダ名> --template=cloudflare/templates/vite-react-template
```
- 質問が出たら、Gitの初期化は「はい」、**その場でのデプロイは「いいえ」**にする(D1や変数を決める前に、デプロイしないため)。
- 生成されるもの(2026-12時点で確認): `src/react-app/`(`main.tsx`、`App.tsx` など)、`src/worker/index.ts`(Honoで `/api/*` を定義)、`index.html`、`vite.config.ts`、`wrangler.json`、`tsconfig.json`(`tsconfig.app.json` / `tsconfig.worker.json` / `tsconfig.node.json` を参照する分割)、`eslint.config.js`、`worker-configuration.d.ts`、`pnpm-workspace.yaml`、`AGENTS.md`、`README.md`、`public/`。
- 主な依存: `hono`、`react`、`react-dom`、`@cloudflare/vite-plugin`、`vite`(7)、`wrangler`(4)、`typescript`、ESLint(typescript-eslint など)。**Tailwind、React Router、zod、Vitest、Prettierは入っていない。**
- `wrangler.json` の設定: `assets.not_found_handling = "single-page-application"`、`nodejs_compat`、`observability`、`upload_source_maps`。

**3. 余計なものを整理する**
- ロックファイルが、`package-lock.json` と `pnpm-lock.yaml` の**両方**できることがある。**`package-lock.json` を削除**し、pnpmだけを使う。
- `pnpm-workspace.yaml`(`esbuild`、`workerd` のビルドスクリプトの許可)は、**残す**。
- サンプルの画面(`App.tsx`、`App.css`、`assets/`、`public/vite.svg`)と、`README.md` は、最初の実装で置き換える。
- テンプレートの `AGENTS.md` は、**15章の内容に置き換える**。
- `wrangler.json` は、**`wrangler.jsonc` に名前を変える**(コメントを書けるため。仕様書は `wrangler.jsonc` で統一)。

**4. バージョンを固定する**: `.node-version`(メジャーだけ)、`package.json` の `packageManager`(pnpmのバージョン)、`engines.node`。

**5. パッケージを足す**(一覧と理由は `06-internals.md` の1.1)
```bash
pnpm add zod @hono/zod-validator discord-interactions react-router
pnpm add -D tailwindcss @tailwindcss/vite vitest @cloudflare/vitest-plugin prettier eslint-config-prettier
```
- BCDiceは、ダイスBotを作る段階で足す(`06-internals.md` の17章)。
- Tailwind CSSのViteプラグイン、`@cloudflare/vitest-plugin` の、現行の導入手順は、各公式の説明で確認する 【要確認】。

**6. 足りない場所を作る**: `src/shared/`、`migrations/`、`scripts/`、`docs/`。`public/` に `_headers`、`robots.txt`(`06-internals.md` の12章)。

**7. 設定を、仕様書の値にそろえる**
- `wrangler.jsonc`: `06-internals.md` の3章(`assets.run_worker_first` を配列で、`keep_vars: true`、`preview_urls: false`、Cron 2本、D1、Rate Limiting、`env.dev`)。**ID・値は書かない**(変数名だけ)。`nodejs_compat`、`observability`、`upload_source_maps` は、残す。
- `tsconfig`: 分割の形は、そのまま使う。`src/shared/` を、画面と Worker の両方から参照できるようにする。
- `.gitignore`: `.dev.vars`、`.prod.vars`、`.wrangler/`、`dist/`、`node_modules/`、バックアップのSQL。
- `.dev.vars.example`: 変数名だけ(`06-internals.md` の3.2)。
- **`package.json` のスクリプトを、3.2の表にそろえる**。テンプレートからの変更点:

  | テンプレート | このプロジェクト |
  |---|---|
  | `check`(`tsc && vite build && wrangler deploy --dry-run`) | `typecheck`、`lint`、`format:check`、`test` をまとめたものに**置き換える**。`wrangler deploy --dry-run` は、`build` のあとの確認として残す(12章) |
  | `cf-typegen` | `types` に名前を変える |
  | `deploy` | `deploy:prod` / `deploy:dev` に変える(`pnpm deploy` との衝突を避ける) |
  | `preview`(`npm run build`) | `pnpm build` に直す(`npm` を使わない) |
  | `lint` | そのまま使う。Prettierとの競合は、`eslint-config-prettier` で防ぐ |
- ESLint、Prettier、Vitest、`.github/workflows/ci.yml`(12章)を整える。

**8. D1を作る**: `wrangler.jsonc` の `d1_databases` には、**`database_id` を書かない**(`binding` と `database_name` だけ)。**最初のデプロイのときに、Cloudflareが、D1を自動で作って割り当てる**(自動プロビジョニング。Workerの名前が、リソース名の接頭辞になる)。開発用と本番用で、別々に作られる。デプロイの手順は、10章(開発用)と11章(本番)。最初のマイグレーションは、`migrations/0001_init.sql`(`03-data.md` の5章)。

**9. 型を生成して、動かす**: `pnpm types`、`pnpm check`、`pnpm dev`。テンプレートのサンプルの画面と `/api/` は、最初の実装(ログイン)で、置き換える。

**10. Gitに登録する**: 最初のコミットのあと、`main` と `develop` を作る。GitHubの既定のブランチは `main`(6.3)。**非公開のリポジトリで作る**(6.4)。Workers Buildsの接続は、11.5。

### 3.1 初回のセットアップ(すでにあるリポジトリを、使い始めるとき)

```bash
git clone <リポジトリ> <フォルダ名> && cd <フォルダ名>
pnpm install
cp .dev.vars.example .dev.vars      # VS Codeで開いて、値を埋める(UTF-8、BOMなし)
pnpm db:migrate:local               # ローカルのD1に、マイグレーションを適用
pnpm db:seed:local                  # 初期データを入れる
pnpm dev                            # http://localhost:5173
```

- Discordのアプリを作らなくても、**開発用ログイン**(4章)で、画面を触れる。
- pnpm 10以降は、依存パッケージのインストール後のスクリプトが、既定で実行されない。`esbuild` や `workerd` の準備が止まったら、`pnpm approve-builds` で許可する。
- **ログインで「no such table」になるとき**(`pnpm dev` のコンソールに、`auth.fail` の `unknown`、または `D1_ERROR`): ローカルのD1に、テーブルがない。`wrangler.jsonc` の `database_id` を変えると(外すと)、ローカルのD1が、別の(空の)ものになる。`pnpm db:migrate:local` を実行する。
- 開発用ログインの失敗の理由は、`pnpm dev` のコンソールに、`auth.fail` として出る(`no_rank_role` は、「階級なしさん」の、正しい動き)。
- ローカルのD1の状態は、`.wrangler/state/`(Git管理外)に保存される。初期化したいときは、このフォルダを削除して、`db:migrate:local` と `db:seed:local` をやり直す。

### 3.2 スクリプトの一覧
| スクリプト | 内容 |
|---|---|
| `dev` | 開発サーバー(画面とWorkerを、同時に動かす) |
| `build` | Node.jsのEOLの日付の取得(`scripts/node-eol.ts`。失敗してもビルドは止めない。06の3.5)、型チェック、ビルド |
| `check` | `typecheck`、`lint`、`format:check`、`test`、`verify:build` を、まとめて実行(CIでも使う) |
| `verify:build` | `build` のあとに `scripts/verify-build.ts` を実行し、**本番のビルドに、開発用の機能が含まれていないこと**を確かめる(4.4)。`check` の中でビルドも行うので、Workers Buildsのビルドコマンド(11.5)では、ビルドが2回走る(数秒) |
| `build:verify` | `build` のあとに `wrangler deploy --dry-run` を実行し、バインディングと設定を確認する(12章の「`build` のあとの確認」) |
| `typecheck` / `lint` / `format` / `format:check` / `test` | それぞれ |
| `types` | `wrangler types`(`worker-configuration.d.ts` の生成) |
| `db:migrate:local` / `db:migrate:dev` / `db:migrate:prod` | マイグレーションの適用(ローカル / 開発用 / 本番) |
| `db:seed:local` | 初期データ(ローカル専用)。`scripts/seed.sql` を、ローカルのD1に流す。何度実行しても、同じ結果になる |
| `db:backup` | `wrangler d1 export` で、バックアップのSQLを `backups/` に保存(`scripts/backup.ts`)。本番が既定、`TARGET=dev` で開発用 |
| `discord:ids` | `FORUM_CHANNEL_ID` のフォーラムのタグのIDの一覧を表示する(`FORUM_TAG_IDS` に入れる値を調べる。`.dev.vars` のBotトークンとフォーラムIDを読む。読み取りだけ) |
| `commands:register` | スラッシュコマンドの登録(`TARGET=dev` / `prod`)。`dev` は `.dev.vars`、`prod` は `.prod.vars`(本番の値。`.gitignore` に入っている。Gitに入れない)から、アプリケーションID・トークン・サーバーIDを読む。環境変数があれば、そちらを優先する。`DISABLE_BOT_DICE=1` なら、ダイスBotは登録しない(登録済みのコマンドは消えない。Cloudflare側の変数は、`.prod.vars` に入らないので、同じ値を書く) |
| `deploy:dev` / `deploy:prod` | 開発用 / 本番への**手動の**デプロイ(本番は、通常は自動デプロイ。11.5)。**`deploy` という名前は避ける**(pnpmの組み込みコマンド `pnpm deploy` と衝突するため。pnpm 11以降は、スクリプトが優先されるが、古いバージョンでは、組み込みのコマンドが動く) |

- `deploy:dev` は `vite build --mode dev` で、リポジトリの `.env.dev`(中身は `CLOUDFLARE_ENV=dev` だけ。秘密ではない)を読み、Cloudflareの環境 `dev` を選ぶ(`CLOUDFLARE_ENV=dev` を直接書くと、OS固有になるため)。
- テストは `test/` に置く(`vitest.config.ts` は、画面用の `vite.config.ts` とは別)。`db:backup` の出力先は `backups/`(Git管理外)。

**スクリプトは、OS固有のコマンドを使わない**(`rm`、`cp`、`FOO=bar cmd` など)。必要な処理は、`scripts/*.ts`(Node.js)で書く。

---

## 4. 開発用の機能

Discordのアプリや、本物のサーバーがなくても、画面と処理を動かせるようにする。

### 4.1 開発用ログイン
- ログイン画面に、**開発用ログイン**のボタンを表示し、初期データのユーザー(管理者、GM、一般、階級違い)から選ぶと、すぐにログインできる。
- セッションの発行は、本物のログインと**同じ関数**を使う(権限の確認も、本番と同じ経路を通る)。

### 4.2 Discordのモック(`DISCORD_MOCK=1`)
`discord/` のクライアントを、**固定データを返す偽の実装**に差し替える(同期、通知、スレッドの一覧、ロールの一覧、チャンネル、絵文字)。投稿は、ログに出力するだけで、実際には送らない。固定データは、初期データのユーザーと対応させる。

### 4.3 開発用の補助
- **現在時刻の差し替え**: 現在時刻は、`now()` 関数から取得する。`DEV_NOW`(例: `2026-12-05T10:00:00+09:00`)を設定すると、その時刻として動く。通知時刻や、期間の判定を、確認しやすくなる。
- **Cronの手動実行**: `POST /api/dev/cron/notify`、`POST /api/dev/cron/sync` で、定期処理を実行する。書き込みなので、`Origin` ヘッダーが必要(例: `curl -X POST -H "Origin: http://localhost:5173" http://localhost:5173/api/dev/cron/notify`。ポートは `pnpm dev` の表示に合わせる)。

### 4.4 本番で動かないようにする
開発用の機能(ログイン、モック、`DEV_NOW`、Cronの手動実行)は、次の**3つをすべて満たすときだけ**、ルートを登録する(それ以外は404)。
1. `.dev.vars` に `DEV_LOGIN=1` がある(本番には存在しない)。
2. リクエストのホストが、`localhost` か `127.0.0.1`。
3. 開発用のビルドである(Viteの開発モード)。

`pnpm check` に、**本番のビルドに、これらのコードが含まれていないこと**を確かめるテストを入れる。

---

## 5. OS差を吸収するルール
- **改行はLF**に固定する。`.gitattributes`(`* text=auto eol=lf`)、`.editorconfig`(`end_of_line = lf`)、Prettierの `endOfLine: "lf"`。
- **`package.json` のscriptsに、OS固有のコマンドを書かない**(3.2)。
- **`.dev.vars` は、VS Codeで、UTF-8(BOMなし)で編集する。** Windows PowerShellの `>` で作ると、文字コードがUTF-16になる場合があり、読み込めない。
- **ファイル名や `import` のパスの、大文字小文字を、正確にそろえる**(`tsconfig` の `forceConsistentCasingInFileNames`)。Windowsは区別しないので、間違いに気づかず、Linux(CI)で壊れる。
- 手順書のコマンドは、**1行ずつ**書く(Windows PowerShell 5.1は、`&&` に対応していない)。
- **日時は、`shared/time.ts` のJST用の関数だけで扱う。** `getHours()` のような、実行環境のタイムゾーンに依存するメソッドは使わない(ESLintで禁止)。テストでは、`TZ` をUTCに固定する。

---

## 6. コードの規約

### 6.1 整形・検査
- **Prettier**: `{ "semi": false, "singleQuote": true, "trailingComma": "all", "printWidth": 100, "endOfLine": "lf" }`(好みで調整してよい)。`prettier-plugin-tailwindcss` で、Tailwindのクラスを並べ替える(任意)。
- **ESLint**: テンプレートの設定に、`eslint-config-prettier` を足して、Prettierとの衝突を避ける。追加のルール: `no-restricted-properties`(ローカル時刻のメソッド)、`dangerouslySetInnerHTML` の禁止。
- **TypeScript**: `strict`。
- 保存時に整形する(`.vscode/settings.json` を共有する)。除外: `dist`、`.wrangler`、`worker-configuration.d.ts`、ロックファイル。
- コミット前のフック(husky、lint-staged)は、入れない。`pnpm check` とCIで足りる。

### 6.2 設計上の規約
`06-internals.md` の2.2のとおり。要点:
- 入口(`routes/`、`interactions/`、`cron/`)は薄く、**本体は `services/`**。
- **SQLは `db/` にだけ**書く。入力は、必ずバインドする。IDの一覧は `json_each` で渡す。
- **権限の判定は、`services/permissions` だけ**。
- 画面から `worker/` の実コードを読み込まない(型だけ)。
- **秘密情報・IDをコミットしない。**
- マイグレーションは**追加のみ**(適用済みのファイルは、編集しない)。

### 6.3 ブランチ戦略(Git Flowをベースにする)
| ブランチ | 役割 |
|---|---|
| `main` | **リリース用**。本番にデプロイされるコード(11.5の自動デプロイの対象) |
| `develop` | **開発の安定用**。次のリリースの候補が集まる |
| 開発用のブランチ | 作業ごとに切る |

- **開発用のブランチは、`main` からは切らない。`develop`(または、`develop` から切った、より上位の統合用のブランチ)から切る。**
- **命名**: `(種類)/(何をするか分かりやすい名前)`。半角の英数字とハイフンで書く短い英語。

  | 種類 | 例 |
  |---|---|
  | `feature` | `feature/add-end-table-command` |
  | `fix` | `fix/notify-time-calculation` |
  | `docs` | `docs/update-api-spec` |
  | `refactor` | `refactor/split-session-service` |
  | `chore` | `chore/update-dependencies` |
  | `test` | `test/add-permission-tests` |

- **反映の流れ**: 開発用のブランチ → PR → `develop` → PR(リリース) → `main`。**変更は、PRだけ**で入れる。
- **マージの方法**: 開発用 → `develop`、`develop` → `main` の**どちらも、マージコミット**(履歴を、そのまま残す)。
- **緊急の修正**も、`fix/` のブランチを `develop` から切り、PRで `develop` に入れたあと、すぐにリリースのPRで `main` に入れる。
- リリースのときに、`main` にタグを付けてもよい(任意)。
- **GitHubの既定のブランチは `main`**(リポジトリの標準の形)。Dependabotは、既定のブランチの設定ファイルを読むので、**年1回だけ、既定のブランチを、一時的に `develop` に変えて使う**(`main` には、pushしない。`08-operations.md` の8.6)。
- **PRを作るときは、向き先(base)を `develop` にする**(既定が `main` のため、画面の初期値は `main`。間違えやすいので注意する。リリースのPRだけ、`main` 向け)。
- **仕様を変えたときは、コードと同じPRで、`docs/` も更新する。**
- **PRのテンプレート**: `.github/pull_request_template.md`(通常のPR)と、`.github/PULL_REQUEST_TEMPLATE/release.md`(リリースのPR。URLに `?template=release.md` を付けて作る)。チェックリストは、AGENTS.md の「守るルール」と合わせる。

### 6.4 ブランチ保護
**目標**: `main` と `develop` に、**直接のpushを禁止し、PRだけを許可**する(CIの成功も、マージの条件にする)。

**制約**: GitHubの無料プランで、ブランチ保護が使えるのは、公開リポジトリだけ。非公開のリポジトリでは、GitHub Pro、Team、Enterpriseなどの、有料プランが必要。ルールセットも、同じ条件。

| 選択肢 | 内容 | 費用 |
|---|---|---|
| A. 公開リポジトリにする | 秘密情報やIDは、Gitに入れない方針なので、コードからは漏れない。ただし、設計や仕様書も公開される | 無料 |
| B. GitHub Pro | 非公開のまま、ブランチ保護が使える | 有料 |
| C. 保護なしで、運用で守る | 直接pushを、自分で避ける。CI(12章)と、デプロイ時の検査(11.5)で、壊れたコードが本番に出ないようにする | 無料 |

**当面は、C**(開発者が、ほぼ1人のため)。**最終的には、公開リポジトリ(A)にする予定**で、公開したら、`main` と `develop` のブランチ保護を有効にする。

**公開する前のチェック**
- [ ] Gitの**履歴に**、トークン・シークレット・IDなどが入っていない(履歴ごと検索する。`.dev.vars` は `.gitignore` に入っている)。
- [ ] `docs/` に、実際のID、URL、サーバー名、個人名が入っていない。
- [ ] `LICENSE` を置いた(閲覧・フォーク・開発のためのローカル実行だけを許可し、運用・再配布・機械学習への利用は許可なしでは禁止)。`package.json` は `"license": "UNLICENSED"`。
- [ ] 公開後の設定: `main` と `develop` のブランチ保護、フォークからのPRのワークフローは承認が必要にする、Secret scanningを有効にする。

---

## 7. データベースとマイグレーション

- ファイルは `migrations/NNNN_説明.sql`(4桁の連番)。**追加のみ**。
- 適用の順番は、**ローカル → 開発用 → 本番**。適用は、メインのプロジェクトからだけ。
- **本番に適用する前に、`pnpm db:backup`** で、バックアップを取る。
- テーブルの再作成が必要な変更は、先頭で `PRAGMA defer_foreign_keys = on` を使う。
- 破壊的な変更(列の削除など)は、2段階(追加 → 移行 → 削除)。**コードを巻き戻しても、新しいスキーマで動く**ようにする(古いコードが、新しい列を無視できる)。
- スキーマの制約が、期待どおり動くことは、テストで確認する(`06-internals.md` の16章)。

---

## 8. テスト
- `pnpm test`(Vitest。Workers上で動かすテストは、`@cloudflare/vitest-plugin`)。**CIでは、`pnpm check` の一部として実行**する。
- 優先順位: ①権限の判定、②利用資格・昼夜・通知日時・同期の計画(純粋な関数)、③スキーマの制約、④本番のビルドに開発用の機能が含まれないこと、⑤Interactionsの署名の検証。
- `TZ` は、UTCに固定する。

---

## 9. Discordの開発環境

本番とは**別の**、テスト用のサーバーと、開発用のアプリケーションを使う。

1. **テスト用のサーバー**: 階級ロール(4つ)、期のロール(例: 24期、25期)、管理者ロール、ロール付与Botのロールを作る。**ロール階層は、管理者ロール > ロール付与Botのロール > 階級・期のロール**。対象のフォーラムと、タグ、管理用チャンネルも作る。
2. **開発用のアプリケーション(3つ)**: 予定管理Bot、ロール付与Bot、ダイスBot。それぞれ、Botを作り、トークン、公開鍵、アプリケーションIDを控える。予定管理Botは、**Server Members Intent** を有効にする。Botを、テスト用のサーバーに招待する(**権限とIntentの詳細は、`05-bots.md` の7章**)。
3. **OAuth2**: 開発用のアプリケーションに、リダイレクトURL `http://localhost:5173/api/auth/callback` と、開発用Workerの `/api/auth/callback` を登録する。
4. 値を、`.dev.vars`(ローカル)と、開発用Workerの変数(10章)に設定する。
5. **コマンドの登録**: `TARGET=dev pnpm commands:register`。

**Interactions(Bot)は、ローカルでは受けられない**(Discordが、公開のURLにしか送れない)。Botのコマンドやボタンの確認は、**開発用のWorkerにデプロイ**して行い、そのURLを、開発用アプリケーションの「Interactions Endpoint URL」に設定する。画面とAPIの開発は、モックで、ローカルで行える。

---

## 10. 開発用のWorker
- `wrangler.jsonc` の `--env dev` で、**別のWorker名・別のD1**にする。
- 手順: `pnpm deploy:dev` でデプロイ(`database_id` が未設定なら、**D1が自動で作られて割り当てられる**) → `pnpm db:migrate:dev` でマイグレーションを適用 → 変数・シークレットを、ダッシュボードで設定。
- **ローカルから `wrangler deploy` したときは、作られたD1のIDが、`wrangler.jsonc` に書き戻される**。この変更は、**コミットしない**(`git restore wrangler.jsonc` で戻す)。ID自体は秘密ではないが、リポジトリは、IDなしで統一する。
- Workers Builds(自動デプロイ)でデプロイしたときは、IDは、リポジトリに書き戻されない。IDは、Cloudflareのダッシュボードで確認する。
- 無料枠の制限は、本番のアカウントとは**別に数えられる**(各自のアカウントなので)。

---

## 11. 本番へのデプロイ

### 11.1 デプロイの方法
- **本番へのコードの反映は、`main` へのマージ**で行う。`main` への変更を、Cloudflareの機能(Workers Builds)が検知して、**自動でデプロイ**する(11.5)。手動のデプロイ(`pnpm deploy:prod`)は、緊急用に残す。
- 本番のCloudflareアカウントの設定(変数、D1、Cron、Workers Builds)と、Discord側の設定は、**環境の作成者(管理者)だけ**が行う。

### 11.2 流れ
```mermaid
flowchart TD
  Dev["ローカルで開発(開発用ログイン・モック)"] --> Feature["開発用ブランチ(develop から切る)"]
  Feature -->|"PR + CI(pnpm check)"| Develop["develop"]
  Develop -->|"必要なら: 開発用Workerで、Botを含めて確認"| Develop
  Develop -->|"リリースのPR + CI"| Main["main"]
  Backup["スキーマの変更があるとき: 本番DBのバックアップと、マイグレーションの適用"] -.->|"マージの前に"| Main
  Main -->|"自動デプロイ(Workers Builds)"| Prod["本番"]
  Prod --> Verify["変数が残っているか、動作の確認、ログの確認"]
  Verify -->|"問題あり"| Rollback["ロールバック(11.4)"]
```

### 11.3 初回のデプロイのチェックリスト
- [ ] 変数とシークレットを、ダッシュボードに設定した(`06-internals.md` の3.2)。**デプロイの直後に、変数が残っているかを確認する**(`keep_vars: true`)。
- [ ] `wrangler.jsonc`: `preview_urls: false`、`observability.enabled: true`、`run_worker_first`、Cron(`0 * * * *`、`0 18 * * *`)、`ratelimits`、D1のバインディング。
- [ ] 本番のD1が、デプロイで自動的に作られたことを確認し、`pnpm db:migrate:prod` を適用した。
- [ ] Discord(本番のアプリケーション): 「Interactions Endpoint URL」(`/interactions/main`、`/interactions/roles`、`/interactions/dice`)を設定した。予定管理Botの「Server Members Intent」を有効にした。OAuth2のリダイレクトURLに、本番のURLを登録した。
- [ ] ロール階層を設定した(管理者ロール > ロール付与Botのロール > 階級・期のロール)。
- [ ] `TARGET=prod pnpm commands:register` で、コマンドを登録した。
- [ ] `public/_headers` のCSPは、最初は `Content-Security-Policy-Report-Only` で配備し、違反がないことを確認してから、本番の名前に切り替える(`06-internals.md` の12.1)。
- [ ] **Workers Builds**: GitHubと接続し、本番のブランチを `main` にした。ビルドコマンドと、デプロイコマンドを設定した(11.5)。非本番ブランチのビルドは、無効のまま。最初の自動デプロイの直後に、変数が残っているかを確認した。
- [ ] 確認: ログイン、予定の入力、卓の作成、回の確定と通知、Botのコマンド、Cron(管理画面の手動同期)、管理用チャンネルへの通知。Workers Logsに、想定外のエラーがない。
- [ ] 不具合が出たときの確認の手順(`08-operations.md` の5章)を、運用者に渡した。

### 11.4 ロールバック
- **コード**: Wranglerで、前のバージョンに戻す(`wrangler rollback`)。スキーマは、7章のとおり、巻き戻しても動くようにしてある。
- **データ**: D1のTime Travel(無料プランは直近7日)で、データベース全体を、その時点に戻せる。ただし、**戻した時点より後の、他の人の変更もすべて消える**ので、最後の手段にする。実質の安全策は、デプロイ前のバックアップのSQLと、同期の3日の猶予。

### 11.5 自動デプロイ(Workers Builds)
Cloudflareの、**Gitと連携したビルド・デプロイの機能**を使う。

| 設定(Worker → Settings → Build) | 内容 |
|---|---|
| Gitリポジトリ | GitHubと接続する |
| 本番のブランチ | `main`。本番のブランチへのpushのたびに、ビルドコマンドに続いて、デプロイコマンドが実行される |
| ビルドコマンド | `pnpm check && pnpm build`。**検査(型、リント、整形、テスト)に失敗したら、ビルドが失敗し、デプロイされない** |
| デプロイコマンド | `npx wrangler deploy`(既定)。Wranglerは、`package.json` のバージョンが使われる |
| 非本番ブランチのビルド | **無効**のまま。有効にすると、本番以外のブランチのpushでもビルドが走る(ビルド時間を消費する) |
| Nodeとpnpmのバージョン | Workers Buildsは、`.node-version` と `packageManager` を読む |

- **無料枠**: Workers Buildsの無料プランは、ビルド時間が月3,000分、同時に1ビルドまで。1回のビルドは、20分でタイムアウトする。このプロジェクトのビルドは、数分なので、足りる。
- **`main` へのマージ = 本番へのデプロイ。** GitHub Actionsの結果とは無関係に動くので、**ビルドコマンドに `pnpm check` を入れて、壊れたコードがデプロイされないようにする**(ブランチ保護が使えない間の、重要な安全装置)。
- **ビルド用の変数**は、Workerの実行時の変数とは、別の設定。通常は、不要。実行時の変数は、これまでどおり、ダッシュボードで管理し、`keep_vars: true` で、デプロイで消えないようにする。
- **マイグレーションは、自動デプロイに含めない**(手動)。スキーマの変更があるときは、リリースのPRを `main` にマージする**前に**、管理者が、`pnpm db:backup` でバックアップを取り、`pnpm db:migrate:prod` を適用する(スキーマは追加のみで、古いコードでも動くので、この順序でよい)。将来、デプロイコマンドに含めることもできる 【将来】。
- **Discordのコマンド**: コマンドの定義を変えたときは、デプロイのあとに、`TARGET=prod pnpm commands:register` を、手動で実行する。
- **失敗したとき**: ビルドが失敗すれば、デプロイされず、前のバージョンが、本番に残る。ビルドのログは、90日間保持される。

---

## 12. CI(GitHub Actions)
- **きっかけ**: `develop` と `main` に対する**プルリクエスト**(変更は、PRだけで入るので、これで足りる)。**ブランチ保護が使えない間は、`develop` と `main` へのpushでも実行する**(直接pushされたときの保険)。
- Ubuntuだけで、`pnpm check` を実行する(Windowsのジョブは作らない)。
- 手順: チェックアウト → pnpm(バージョンは `packageManager` から)→ Node.js(`node-version-file: .node-version`、pnpmのキャッシュ。**ワークフローに、バージョンを直接書かない**)→ `pnpm install --frozen-lockfile` → `pnpm check`。
- ブランチ保護が使えるようになったら、**このチェックの成功を、マージの条件にする**。
- **デプロイは、Actionsではなく、Workers Buildsが行う**(11.5)。CIには、秘密情報を渡さない。
- 非公開のリポジトリでは、Actionsの実行時間に、月の上限がある(無料プラン)。`pnpm check` は、数分で終わるようにする。

---

## 13. よくあるつまずき
| 症状 | 原因・対処 |
|---|---|
| WSLで、動作が遅い、変更が検知されない | リポジトリが、`/mnt/c/` の下にある。`~/` の下に移す |
| `.dev.vars` の値が読まれない | 文字コード(UTF-16、BOM)。VS Codeで、UTF-8(BOMなし)で保存し直す |
| `workerd` や `esbuild` が動かない | pnpmが、インストール後のスクリプトを許可していない。`pnpm approve-builds` |
| 差分が、改行だらけになる | LFに揃っていない。`.gitattributes` と `.editorconfig` を確認する |
| Linux(CI)だけで、`import` が失敗する | ファイル名の大文字小文字の違い |
| Botのコマンドが、ローカルで反応しない | Interactionsは、ローカルには届かない。開発用Workerにデプロイして確認する(9章) |
| 日時が、ずれる | `getHours()` など、実行環境のタイムゾーンに依存するメソッドを使っている。JST用の関数を使う |
| `wrangler login` で、ブラウザが開かない(WSL) | 表示されたURLを、手動で開く。または、APIトークン(`CLOUDFLARE_API_TOKEN`)を使う |
| Dev Containerで、`localhost:5173` が開けない | Viteが、IPv6(`::1`)だけで待ち受けていると、コンテナのポート転送がつながらない。`vite.config.ts` の `server.host` を `127.0.0.1` に固定している(`0.0.0.0` や `true` にしない: 開発用ログインが、同じネットワークの人に見える) |
| ローカルのDBを初期化したい | `.wrangler/state/` を削除して、`db:migrate:local` と `db:seed:local` をやり直す |
| `pnpm dev` が「This Worker requires compatibility date … newest date supported by this server binary」で起動しない | `wrangler.jsonc` の `compatibility_date` が、`@cloudflare/vite-plugin` の `workerd` の対応より新しい。`wrangler` や Vitest が対応していても、`pnpm dev` が使うものが古いことがある。エラーに出る日付以前にする(`08-operations.md` の8章) |
| `pnpm deploy` を実行したら、別のコマンドが動いた | pnpmの組み込みの `deploy`(ワークスペースのパッケージを配布するコマンド)と、名前が衝突している。スクリプトは `deploy:prod` の名前で呼ぶ |

---

## 14. Dev Container
保守を引き継ぐ初心者が、**「コンテナで開く → `pnpm dev`」だけ**で動かせるようにするためのもの(開発用ログインと、初期データがあるので、CloudflareやDiscordの設定は要らない)。設定は、`.devcontainer/devcontainer.json`。

- 内容: Node.js LTSのイメージ(`mcr.microsoft.com/devcontainers/typescript-node:26-trixie`。メジャーは `.node-version` と合わせる)、`postCreateCommand` で、`pnpm` の導入、`pnpm install`、`.dev.vars.example` から `.dev.vars` の作成(すでにあれば、上書きしない)、`db:migrate:local`、`db:seed:local`。ポート `5173` の転送、VS Codeの拡張(2章のもの)。
- **Node.js 25以降は、corepackが同梱されない**ので、pnpmは `npm install -g pnpm` で入れる。使うバージョンは、`package.json` の `packageManager` に従って、pnpmが切り替える。
- Node.jsのメジャーを更新するとき(`08-operations.md` の8.3)は、`.node-version` と、このイメージのタグも、そろえる。
- Windowsでは、Docker Desktop(WSL2バックエンド)と、VS CodeのDev Containers拡張が必要(Docker Desktopのライセンスの条件は、利用者の規模によって異なるので、確認する)。
- **WindowsのフォルダをそのままマウントするとI/Oが遅い**ので、「Clone Repository in Container Volume」を使う。
- 作者の標準の環境は、WSL2(1章)。コンテナは、標準ではなく、引き継ぐ人のための選択肢。

---

## 15. AI向けの指示書

### 15.1 方針
- **本体は、`AGENTS.md` の1つ**。ツール固有のファイルは、そこへのポインタだけにする。**使うツールの分だけ**作る。

| ファイル | 対象 | 内容 |
|---|---|---|
| `AGENTS.md` | 多くのツール(本体) | 15.2 |
| `CLAUDE.md` | Claude Code | `@AGENTS.md` を取り込む1行(固有の注意があれば追記) |
| `.github/copilot-instructions.md` | GitHub Copilot | `AGENTS.md` と `docs/` へのポインタ |
| `.cursor/rules/*.mdc` | Cursor | ポインタ |
| `GEMINI.md` | Gemini | ポインタ |

- **実質の内容は、`AGENTS.md` と `docs/` だけ**に書く(複数のファイルに書くと、食い違う)。
- テンプレートを生成した直後に、`ls -a` で、**すでに指示書のファイルがあるかを確認**する。あれば、上書きせずに統合する(テンプレート由来の内容は、「Cloudflare固有の注意」の節に残す)。

### 15.2 `AGENTS.md` の中身(50〜100行を目安に)
```markdown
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
```
