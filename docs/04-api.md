# 04. API仕様

| 項目 | 内容 |
|---|---|
| 目的 | WebのAPI(`/api/*`)と、DiscordのInteractionsの入口(`/interactions/*`)の仕様を定める |
| 対象読者 | フロント・バックエンドの実装者、AIコーディングツール |
| 前提 | データの構造は `03-data.md`。認証の流れ、Cron、ルール表は `06-internals.md` |
| 最終更新 | 2026-12-15 |

**ラベル凡例**: 【将来】今回は実装しない

---

## 1. 共通ルール

### 1.1 基本
- パスは `/api/*`(Web用)と `/interactions/*`(Discord用)。**どちらにも該当しないパスは、静的ファイル(画面)**として返る。未知の `/api/*` は、JSONの404を返す。
- リクエスト・レスポンスは、JSON(UTF-8)。ただし、認証の `/api/auth/*` は、リダイレクト(302)で応答する。
- フロントは、HonoのRPC(`hc<AppType>`)で型を共有する。**画面から `worker/` を読み込むのは、型(`import type { AppType }`)だけ**。
- CORSのヘッダーは付けない(画面とAPIは、同じオリジン)。

### 1.2 データ形式
| 種類 | 形式 | 例 |
|---|---|---|
| 日付 | `YYYY-MM-DD`(JST) | `"2026-12-12"` |
| 時刻の入力 | `HH:mm`(JST、24時間) | `"21:00"` |
| 日時(一点) | UNIX秒(UTC)の整数 | `1796558400` |
| 昼夜(`period`) | `"day"` / `"night"`(DBの `day_or_night` に対応) | |
| 参加者の範囲(`audience`) | `"all"` / `"selected"` | |
| 予定の状態 | `"ok"` / `"ng"` / `null`(未入力) | |
| ID | 文字列。内部IDはUUID、DiscordのIDは数字の文字列 | |
| 真偽値 | JSONの `true` / `false`(DBでは0/1) | |

日時の表示は、画面が `shared/` のJST用の関数で変換する。日付が必要なAPIの入力は、日付を `date`、時刻を `startTime` のように、別の項目で受ける。

### 1.3 共通の型
```ts
type Period = 'day' | 'night'
type Audience = 'all' | 'selected'
type Status = 'ok' | 'ng' | null

type UserSummary = {
  id: string
  displayName: string
  avatarUrl: string          // 既定のアイコンの場合も、URLを返す(サーバーで組み立てる)
  rankLevel: number | null
  term: number | null
}

type ScheduleEntry = {
  date: string
  dayStatus: Status;  dayNote: string | null
  nightStatus: Status; nightNote: string | null
}

type Lock = { date: string; period: Period; gameId: string; gameName: string; sessionId: string }

type SessionDetail = {
  id: string
  gameId: string
  date: string
  period: Period
  startAt: number
  audience: Audience
  participants: UserSummary[] | null   // audience = 'selected' のときだけ。'all' は null
  // 以下は、GM・管理者にだけ返す(それ以外は null)
  notifyAt: number | null
  notifyState: 'none' | 'pending' | 'retrying' | 'failed' | 'sent' | null
}
```
`notifyState` は、`03-data.md` の「当日通知の状態」の表に対応する: 当日通知なし = `none`、送信待ち = `pending`、再試行待ち = `retrying`、失敗(上限) = `failed`、送信済み = `sent`。

### 1.4 認証と認可
- セッションは、Cookie `__Host-session`(HttpOnly、Secure、SameSite=Lax)。`/api/auth/*` 以外は、すべてログインが必須。
- 次の場合は、**401**を返す: Cookieがない、形式が不正、セッションが存在しない、期限切れ、ユーザーが `left_at` を持つ(資格喪失・脱退)。Cookieがない、形式が不正な場合は、D1に問い合わせる前に拒否する。
- 権限の判定は、`services/permissions` の関数に集約する(「GMか」「管理者か」を、各APIに直接書かない)。
- **管理者の書き込み操作は、実行のたびにDiscordでロールを再確認する**(キャッシュの `is_admin` だけでは通さない)。再確認でDiscordが失敗したら拒否する(500、「エラーが発生しました」)。
- **`/api/circle/*` は、管理者以外には、存在しないパスと同じ404**を返す(403ではなく)。管理用のAPIの存在を、権限のない人に知らせないため。画面の `/circle` も、管理者以外には404の画面を出す。
- 権限の一覧は、2章。

### 1.5 書き込みの保護
POST・PATCH・PUT・DELETE は、リクエストの `Origin` が自分のサイトと一致しなければ、**403**(`forbidden`)で拒否する。`/interactions/*` と、`GET` は対象外。

### 1.6 エラー
JSONのAPIは、次の形で返す。
```json
{ "error": { "code": "validation_error", "message": "日付の形式が正しくありません" } }
```

| HTTP | `code` | 意味 |
|---|---|---|
| 400 | `validation_error` | 入力の形式・範囲の違反 |
| 400 | `out_of_range` | 入力できる期間の外(予定は今日〜翌月末)、または過去 |
| 400 | `invalid_notify_channel` | 通知先が、対象のフォーラムのスレッドでない、対象のタグがない、ロックされている、存在しない |
| 400 | `gm_required` | メンバーに、GMが含まれていない |
| 400 | `role_not_allowed` | ロール付与パネルに、使えないロール(管理者・上位の階級・Bot以上)が含まれている |
| 401 | `unauthorized` | 未ログイン・期限切れ・資格喪失 |
| 401 | `login_failed` | ID/Passでのログインの失敗(理由は、区別しない。3.3.1) |
| 403 | `forbidden` | 権限がない、またはOriginが不正 |
| 404 | `not_found` | 対象がない(管理者以外の `/api/circle/*` も同じ) |
| 409 | `login_id_taken` | ID/Passのログインとして、他のユーザーが使っているID |
| 409 | `slot_taken` | 同じ卓の同じ日・昼夜に、すでに回がある |
| 409 | `notice_disabled` | 当日通知なしの回に、通知の再送を求めた |
| 413 | `payload_too_large` | リクエストの本文が大きすぎる(10KBまで) |
| 429 | `rate_limited` / `cooldown` | 短時間に呼びすぎ。`Retry-After`(秒)のヘッダーを付ける |
| 502 | `discord_error` | Discord APIの失敗(取得・送信) |
| 503 | `service_unavailable` | Node.jsのサポート期限(EOL)の翌日からの、サイトの停止(既定で有効。`06-internals.md` の3.5) |
| 500 | `server_error` | 想定外のエラー |

- ユーザーへ見せる文言は、画面が `code` から決める。`message` は、開発者向けで、サーバー内部の詳細(例外の内容、SQL、IDの存在など)を含めない。
- 認証まわりの失敗は、画面には「認証に失敗しました」「エラーが発生しました」の2種類だけを見せる(3.1・3.2)。詳しい理由は、Workersのログにだけ残す。

### 1.7 入力の検証
すべての入力は、zodで検証する(未知のキーは拒否)。

| 項目 | ルール |
|---|---|
| `date` | 実在する日付(`YYYY-MM-DD`) |
| 予定の入力できる日付 | **今日〜翌月末**(JST)。過去は不可 |
| 回の日付 | 同上。かつ、開始日時が現在より後 |
| `startTime` | `00:00`〜`23:59` |
| `notifyHour` | 0〜23の整数、または `null`(通知しない)。省略すると既定の11 |
| メモ(`*Note`) | 50文字以内。空文字は `null` として扱う |
| 卓名(`name`) | 前後の空白を除いて、1〜50文字 |
| `userIds` / `memberIds` | 在籍中のユーザーのID。100件まで(DBへは `json_each` で渡す。03-data の1章) |
| `q`(メンバー検索) | 12文字まで(`LIKE` のパターンが50バイトまでのため) |
| 期間(`from`・`to`) | `from <= to`、期間は93日まで。省略できるAPIでは、既定は今日〜翌月末 |
| `limit` | 既定50、最大100(卓の過去の回は、既定5) |
| リクエストの本文 | 10KBまで |

### 1.8 ページ送り
- 一覧は、**必ず `limit` に上限を持つ**(全件を返さない)。
- 続きの取得は、**カーソル方式**(`before=<カーソル>`)。カーソルは、サーバーが作る不透明な文字列で、画面は中身を解釈しない。レスポンスの `nextCursor` が `null` なら、最後。

### 1.9 レート制限(Worker内)
WorkersのRate Limiting binding(10秒または60秒の窓。Cloudflareの拠点ごとの、おおよその制限)を使う。上限は、運用しながら調整する。キーは、認証済みのAPIではユーザーID、認証前のAPIだけIPアドレス(IPは複数の人で共有されることがあるので、緩めにする)。bindingは厳密な上限ではなく(実際には、設定の数倍まで通ることがある)、緩いフィルタとして使う(`06-internals.md` の12.5)。

| 対象 | キー | 目安 |
|---|---|---|
| 認証前(`/api/auth/*`) | IPアドレス | 60秒に20回 |
| 読み取り(`GET`) | ユーザーID | 60秒に120回 |
| 書き込み | ユーザーID | 60秒に30回 |
| Discord APIを呼ぶもの(`forum-threads`、`sync`、`discord/*`) | ユーザーID | 60秒に5回 |
| 手動同期 | (全体) | 1分のクールダウン(非ドライランのみ) |

超過すると、429(`rate_limited`)と `Retry-After` を返す。無料枠(1日10万リクエスト)は、Workerに届いた時点で消費されるので、この制限だけでは守れない(`06-internals.md`)。

### 1.10 操作ログ
下表の「ログ」が○のAPIは、`audit_logs` に、誰が・いつ・何を・変更の要約を記録する(9章に `action` の一覧)。自分の予定の編集は、記録しない。

---

## 2. 認可(誰が何をできるか)

| 操作 | 一般(階級あり) | その卓のGM | 管理者 |
|---|---|---|---|
| ログイン、自分の情報、ホーム | ○ | ○ | ○ |
| 自分の予定の閲覧・編集 | ○(本人のみ) | ○ | ○ |
| 他人の予定の編集 | × | × | ○(`/api/circle/*`) |
| 卓の一覧・詳細、空き状況、カレンダー(限定の回も含む) | ○ | ○ | ○ |
| ユーザー選択用の一覧(最小限の情報) | ○ | ○ | ○ |
| 卓の作成 | ○(作成者がGMになる) | ○ | ○ |
| 卓の編集・削除、メンバーの変更 | × | ○ | ○ |
| GMの変更 | × | × | ○ |
| 回の確定・編集・取消 | × | ○ | ○ |
| 通知先の候補の取得 | ○ | ○ | ○ |
| 通知の手動再送 | × | × | ○ |
| メンバー一覧・詳細(操作用の項目つき) | × | × | ○ |
| 同期の実行、操作ログ、ロール付与パネル | × | × | ○ |

- 「一般」でも、階級を持っていることが、ログインの条件(`users` に行がある)。
- 「GM」は、`games.gm_user_id` と一致する人。GMが不在(NULL)の卓は、管理者だけが編集できる。

---

## 3. 認証・自分

### 3.1 `GET /api/auth/login`
- **権限**: 公開。**クエリ**: `next`(任意。ログイン後の戻り先)。
- **動作**: `state` を作り、短命のCookie `__Host-oauth_state`(10分、HttpOnly、Secure、SameSite=Lax。`next` も同じCookieに入れる)に保存して、Discordの認可画面へ302。スコープは `identify` のみ。
- `next` は、**`/` で始まり、`//` や `\` を含まず、長さに上限のある相対パス**だけを許可する。それ以外は、`/` として扱う。
- すでにログイン済みなら、`/` へ302。

### 3.2 `GET /api/auth/callback`
- **権限**: 公開。**クエリ**: `code`、`state`。
- **成功**: セッションを発行し(Cookie `__Host-session`、30日)、`state` のCookieを削除して、`next` または `/` へ302。
- **失敗**: JSONではなく、`/login?error=auth` または `/login?error=server` へ302。画面は、この値だけで文言を決める(クエリの文字列をそのまま表示しない)。

| 画面 | 該当する失敗 |
|---|---|
| `error=auth`(認証に失敗しました) | サーバーのメンバーでない、階級ロールがない、`state` の不一致、`code` が不正、ユーザーが認可を拒否 |
| `error=server`(エラーが発生しました) | Discord APIの障害、D1の障害、その他の想定外 |

- 失敗の**詳細な理由**(`not_member`、`no_rank_role`、`state_mismatch`、`token_exchange_failed`、`discord_api_error`、`db_error` など)は、Discord IDとともに、Workersのログにだけ残す。DBには書かず、トークン・`code`・`state` はログに出さない。
- 処理の順序は、`state` の照合 → トークン交換 → ユーザー情報 → メンバー情報(Botトークン) → 利用資格の判定 → ユーザー作成・更新 → セッション発行。**`state` の照合が最初**で、不一致ならDiscordに問い合わせない。詳細は `06-internals.md`。

### 3.3 `POST /api/auth/logout`
- **権限**: ログイン。現在のセッションを削除し、Cookieを消す。**204**。ログは残さない。

### 3.3.1 `POST /api/auth/password`
- **権限**: 公開(IPアドレスで制限する: `AUTH_LIMITER`、60秒に20回)。ID/Passでのログイン。
- **入力**: `{ "loginId": "…", "password": "…" }`(`loginId` は64文字まで、`password` は256文字まで。大文字小文字を区別しないID)。
- **成功**: **204**。セッションを発行する(Cookie `__Host-session`、30日。3.2と同じ)。
- **失敗**: **401 `login_failed`**(「認証に失敗しました」)。**IDがない、パスワードが違う、形式が不正、Discordでの利用資格がない**は、**すべて同じ応答**にして、理由は返さない(詳しい理由は、ログにだけ残す)。Discordの障害などは、`server_error`(500)。
- **処理の順序**: ログインIDで探す → パスワードを検証する(**IDがなくても、ダミーのハッシュを計算して、時間をそろえる**) → **Discordで利用資格を確認する**(3.2と同じ関数。資格を失っていれば、`left_at` の設定とセッションの削除も、同じに行う) → セッションを発行する。

### 3.4 `GET /api/me`
- **権限**: ログイン。
```json
{
  "user": { "id": "…", "displayName": "…", "avatarUrl": "…", "rankLevel": 2, "term": 24 },
  "isAdmin": false,
  "adminAlert": null,
  "config": { "termPrefix": "", "termSuffix": "期", "discordGuildId": "…", "rolesBotEnabled": true }
}
```
- `config` は、画面の表示用(期の表記、DiscordのスレッドへのリンクのためのサーバーID、ロール付与Botを使うか)。`rolesBotEnabled` が `false`(`DISABLE_BOT_ROLES=1`)なら、画面は、ロール付与パネルのタブを出さない。
- `adminAlert` は、**管理者にだけ**入る(それ以外は `null`)。Node.jsのサポート期限(EOL)が近づいた、または過ぎたときの警告で、画面は、全ページの上部のバナーに使う。例: `{ "nodeEol": { "level": "warn", "major": 26, "eolDate": "2029-04-30", "daysLeft": 150, "enforced": true } }`。`level` は、`warn`(残り180日以内)/ `critical`(30日以内)/ `expired`(期限切れ)。警告がなければ `null`。

### 3.5 `GET /api/home`
- **権限**: ログイン。自分が参加している**進行中の卓すべて**の、次の回。件数の上限はなく、「さらに表示」もない。
```json
{
  "games": [
    { "id": "…", "name": "…",
      "next": { "sessionId": "…", "startAt": 1796558400, "period": "night" } },
    { "id": "…", "name": "…", "next": null }
  ]
}
```
- **並び順**: 次回のある卓を日時の昇順、その後に次回のない卓(画面では「次回:未定」)を、卓名順。
- **対象の回**: 日付が今日(JST)以降で、`audience = 'all'`、または自分が `session_members` に入っているもの。クエリは `03-data.md` の7章。
- **記入状況**は、このAPIには含めない。画面が、`GET /api/me/schedule` の結果から数える(同じデータの二重計算を避ける)。

---

## 4. 自分の予定

### 4.1 `GET /api/me/schedule?from=&to=`
- **権限**: ログイン(本人)。`from`・`to` は必須(期間は93日まで)。
```json
{
  "entries": [
    { "date": "2026-12-12", "dayStatus": "ok", "dayNote": null,
      "nightStatus": "ng", "nightNote": "仕事次第" }
  ],
  "locks": [
    { "date": "2026-12-12", "period": "night", "gameId": "…", "gameName": "…", "sessionId": "…" }
  ]
}
```
- `entries` に、未入力の日は含まれない。
- `locks` は、自分が参加する確定済みの回がある枠(予定のロール)。画面は、この枠を選択不可にして、卓名を表示する。
- ホーム画面は、`/api/home`・`/api/calendar`・このAPIを、並列で呼ぶ(記入状況の集計、カレンダー上の自分の入力の表示に使う)。

### 4.2 `PATCH /api/me/schedule/:date`
- **権限**: ログイン(本人)。**入力できる日付**: 今日〜翌月末(1.7)。
- **入力**: 変更する項目だけを送る。`null` はクリア(未入力に戻す)。
```json
{ "dayStatus": "ok", "nightStatus": null, "nightNote": "21時以降なら" }
```
- **出力**: 
```json
{ "entry": { "date": "2026-12-12", "dayStatus": "ok", "dayNote": null,
             "nightStatus": null, "nightNote": "21時以降なら" },
  "ignored": [] }
```
  - 4項目がすべて空になると、行を削除して、`entry` は `null`。
  - **予定のある枠を `ok` にする更新は、無視**して、その枠を `ignored`(`"day"` / `"night"`)に入れる。保存済みの値は書き換えない(回が取り消されたら、元の入力に戻る)。
- **エラー**: `out_of_range`(過去、または翌月末より先)、`validation_error`。
- **ログ**: なし。

> 将来、まとめ入力を実装するときは、`PUT /api/me/schedule`(複数日を一括)を追加する 【将来】。

---

### 4.5 ID/Passの設定(自分の分だけ)
ログイン中のユーザーが、自分のID/Passを、設定・変更・解除する(Discordでログインした状態でも、ID/Passでログインした状態でも、できる)。1人に1つ。パスワードは、**PBKDF2-SHA256**のハッシュだけを保存する(`06-internals.md` の5.5)。

| API | 内容 | ログ |
|---|---|---|
| `GET /api/me/password` | `{ "loginId": "…" }`(未設定なら `null`) | |
| `PUT /api/me/password` | 設定・変更。入力は `{ "loginId": "…", "password": "…" }`。**204**。他のユーザーが使っているIDなら、**409 `login_id_taken`** | ○ `user.password.set` |
| `DELETE /api/me/password` | 解除。**204**。未設定なら `not_found` | ○ `user.password.remove` |

- **ログインID**: 半角英数字と `-` `_`、3〜32文字。**小文字にそろえて保存**する(大文字小文字は区別しない)。
- **パスワード**: 12〜128文字(文字数は、コードポイントで数える。前後の空白も、パスワードの一部)。**ログインIDと同じ(大文字小文字を無視)は不可**。
- 違反は `validation_error`。余計な項目は、拒否する。操作ログには、**パスワードもハッシュも、含めない**。

## 5. 卓

### 5.1 `GET /api/games?scope=&status=`
- **権限**: ログイン。`scope`: `mine`(既定。自分が参加)/ `all`。`status`: `active`(既定)/ `ended`。
```json
{
  "games": [
    { "id": "…", "name": "…", "status": "active",
      "gm": { "id": "…", "displayName": "…", "avatarUrl": "…", "rankLevel": 3, "term": 20 },
      "memberCount": 5, "notifyChannelSet": true,
      "next": { "sessionId": "…", "startAt": 1796558400, "period": "night" } }
  ]
}
```
- `gm` は、GM不在なら `null`。`next` は、リクエストした人が見られる、次の回(なければ `null`)。

### 5.2 `POST /api/games` ログ○
- **権限**: ログイン。作成した人が、GMになり、メンバーにも入る(同じ操作で保存する)。
- **入力**: `{ "name": "…", "notifyChannelId": "…" | null, "memberIds": ["…"] }`(`notifyChannelId` と `memberIds` は任意)。`memberIds` は、在籍中のユーザーのID(100件まで)。**作成した人は、指定しなくても、自動でGMとメンバーに含まれる**。メンバーも、卓の作成と同じ操作で保存する。
- **出力**: 201 `{ "id": "…" }`。
- **検証**: `notifyChannelId` を指定したら、Discordで、対象のフォーラム配下のスレッドであること、対象のタグが付いていること、ロックされていないことを確認する(違反は `invalid_notify_channel`。Discordの失敗は `discord_error`)。**同じスレッドを、複数の卓が使ってもよい**(重複のエラーはない)。

### 5.3 `GET /api/games/:id`
- **権限**: ログイン(限定しない)。
```json
{
  "id": "…", "name": "…", "status": "active",
  "gm": { "…": "UserSummary、またはnull" },
  "notify": { "channelId": "…" },
  "members": [ { "…": "UserSummary" } ],
  "upcomingSessions": [ { "…": "SessionDetail(今日以降の回すべて)" } ],
  "pastSessions": { "items": [ { "…": "SessionDetail(直近5件)" } ], "nextCursor": "…" },
  "permissions": { "canEdit": true, "canManageSessions": true }
}
```
- `notify` は、通知先が未設定なら `null`。スレッドへのリンクは、`config.discordGuildId` とチャンネルIDから、画面が組み立てる。
- `permissions` は、画面でボタンを出すかどうかの判断用。**実際の権限の確認は、サーバーが各APIで行う**。
- `SessionDetail` の `notifyAt` と `notifyState` は、GM・管理者にだけ入る。

### 5.4 `GET /api/games/:id/sessions?before=&limit=`
- **権限**: ログイン。過去の回を、新しい順に取得する(「もっと見る」用)。`limit` の既定は5。
- **出力**: `{ "items": [SessionDetail], "nextCursor": "…" | null }`。

### 5.5 `PATCH /api/games/:id` ログ○
- **権限**: GM・管理者。`gmUserId` は、管理者のみ。
- **入力**(変更する項目だけ): `{ "name"?, "status"?: "active" | "ended", "notifyChannelId"?: "…" | null, "gmUserId"?: "…" }`
- **動作**
  - `status` を `ended` にすると `ended_at` を設定し、`active` に戻すと空にする。
  - `notifyChannelId` を変えるときの検証は、5.2と同じ。`null` で通知先を解除する(通知は行われなくなる)。
  - `gmUserId` を変えると、新しいGMを、メンバーにも追加する(以前のGMは、メンバーに残る)。

### 5.6 `PUT /api/games/:id/members` ログ○
- **権限**: GM・管理者。メンバーを、まるごと置き換える。
- **入力**: `{ "userIds": ["…", "…"] }`。**GMを必ず含める**(違反は `gm_required`)。在籍中のユーザーだけ。
- **動作**: 外れたメンバーは、限定の回の参加者からも、自動で外れる(DBの外部キー)。
- **出力**: `{ "memberCount": 5 }`。

### 5.7 `DELETE /api/games/:id` ログ○
- **権限**: GM・管理者。回、メンバー情報も削除される。**204**。

### 5.8 `GET /api/games/:id/availability?from=&to=`
- **権限**: ログイン(限定しない。他の卓の状況も見られる)。期間の既定は、今日〜翌月末。
```json
{
  "members": [
    { "user": { "…": "UserSummary" },
      "entries": [ { "…": "ScheduleEntry" } ],
      "locks": [ { "date": "2026-12-12", "period": "night", "gameId": "…", "gameName": "…" } ] }
  ],
  "sessions": [ { "…": "SessionDetail(この卓の、期間内の確定済みの回)" } ]
}
```
- `members` は、GMを含む、在籍中のメンバー。
- `locks` は、そのメンバーが参加する、確定済みの回がある枠(別の卓も含む)。**限定の回の存在も、全員に見える**(秘匿するのは卓の内容)。
- 「全員○の枠だけ」の絞り込みは、画面が計算する。ロックされた枠は、×として扱う。

### 5.9 `GET /api/users/options`
- **権限**: ログイン。ユーザー選択(`UserPicker`)用の、最小限の一覧。
- **出力**: `{ "users": [UserSummary] }`(在籍中のみ、表示名順)。管理者用の項目(Discord ID、`left_at` など)は含めない。

### 5.10 `GET /api/discord/forum-threads`
- **権限**: ログイン。通知先の候補。**呼び出しのたびに、Discordからその場で取得**する(キャッシュしない。画面の「更新」ボタンは、この再取得)。
```json
{
  "threads": [
    { "id": "…", "name": "…", "archived": false,
      "linkedGames": [ { "id": "…", "name": "…", "status": "active" } ] }
  ]
}
```
- **取得するもの**: 対象のフォーラム配下で、対象のタグが付いたスレッド。アクティブなものと、アーカイブ済みの公開スレッドの両方。**ロックされたものは除く**。
- `linkedGames` は、すでにそのスレッドを通知先にしている卓。**参考の表示で、選択を妨げない**(複数の卓が共有できる)。
- **レート制限**: 60秒に5回(1.9)。Discordの失敗は `discord_error`(502)。

---

## 6. 回(セッション)

回は、**確定済みのものだけ**を扱う(調整中の状態はない)。日付と昼夜は、開始時刻から決まる(`03-data.md` の8章)。

### 6.1 共通の入力
```json
{
  "date": "2026-12-12",
  "startTime": "21:00",
  "notifyHour": 11,
  "audience": "all",
  "memberIds": [],
  "notice": true
}
```

| 項目 | 内容 |
|---|---|
| `date`, `startTime` | 必須。画面は、昼なら13:00、夜なら21:00を、初期値として入れる。開始日時が現在より後であること |
| `notifyHour` | 当日通知を送る時刻(JSTの0〜23)。省略 = 11。`null` = 通知しない(`notify_at` を NULL にする) |
| `audience` | `"all"`(既定)/ `"selected"` |
| `memberIds` | `audience = "selected"` のときだけ指定する(卓のメンバーの中から。GMは自動で含まれる) |
| `notice` | 確定・変更・取消の通知を送るか。既定 `true`、`false` で送らない |

### 6.2 `POST /api/games/:id/sessions/preview`
- **権限**: GM・管理者。入力は6.1と同じ。**何も保存しない**。確定前の確認用。
```json
{
  "startAt": 1796558400, "period": "night", "notifyAt": 1796522400,
  "participants": [ { "…": "UserSummary" } ],
  "warnings": {
    "unavailable": [ { "…": "UserSummary(その枠を×にしている人)" } ],
    "conflicts": [ { "user": { "…": "UserSummary" }, "gameName": "…" } ],
    "unanswered": [ { "…": "UserSummary(未入力の人)" } ]
  }
}
```
- 警告は、**参加者として選ばれた人だけ**が対象。`notifyAt` は、実際に通知される日時のプレビュー(`notifyHour = null` なら `null`)。警告があっても、確定は止めない。

### 6.3 `POST /api/games/:id/sessions` ログ○
- **権限**: GM・管理者。入力は6.1。
- **出力**: 201
```json
{ "session": { "…": "SessionDetail" }, "notice": "sent" }
```
  - `notice`: `"sent"`(送信した)/ `"skipped"`(通知先が未設定、または `notice: false`)/ `"failed"`(送信に失敗した。画面は「通知の送信に失敗しました。手動でお知らせください」と表示する)。**通知に失敗しても、回の作成は成功**。
- **動作**
  - 確定の通知を、**通知先のスレッドに、参加者へのメンションつき**で送る(書式は 01-functional)。
  - 確定した時点で、計算した通知日時がすでに過去なら、`notify_at` は NULL(当日通知なし)。
- **エラー**: `validation_error`、`out_of_range`、`slot_taken`(同じ卓の同じ日・昼夜)、`forbidden`。

### 6.4 `PATCH /api/games/:id/sessions/:sid` ログ○
- **権限**: GM・管理者。変更する項目だけを送る(6.1の項目)。
- **動作**
  - 開始日時を変えたら、`date`、`day_or_night`、`notify_at` を再計算し、通知の状態(`notified_at`、`notify_attempts`、`notify_error`)をリセットする。**`startAt` が変わったときだけ**、「予定変更」の通知(旧 → 新の日時、参加者へのメンション)を送る。通知時刻や参加者だけを変えたときは、通知しない。
  - **参加者(`audience`、`memberIds`)を変えても、自動では通知しない**。
  - `notifyHour` を変えたら、`notify_at` を再計算して、通知の状態をリセットする。
- **出力**: 6.3と同じ。

### 6.5 `DELETE /api/games/:id/sessions/:sid` ログ○
- **権限**: GM・管理者。**クエリ**: `notice=false` で、取消の通知を送らない。
- **動作**: 行を削除する(履歴は、操作ログに残る)。「予定取消」の通知を送る。
- **出力**: 200 `{ "notice": "sent" | "skipped" | "failed" }`。

### 6.6 `GET /api/calendar?from=&to=`
- **権限**: ログイン。全体のカレンダー用。進行中の卓の、確定済みの回(限定の回も含む)。
```json
{
  "sessions": [
    { "id": "…", "gameId": "…", "gameName": "…", "date": "2026-12-12",
      "period": "night", "startAt": 1796558400, "isParticipant": true,
      "members": [ { "id": "…", "displayName": "…", "avatarUrl": "…", "rankLevel": 3, "term": 12 } ] }
  ]
}
```
- `isParticipant` は、自分が参加する回か(自分が参加する回を濃く表示するために使う)。
- `members` は、その回の参加者(在籍中のみ)。「全員」の回は卓のメンバー、限定の回は選ばれた人。カレンダーの軽い詳細に表示する。

---

## 7. 管理(`/api/circle/*`)

すべて**管理者のみ**。管理者以外は、404(1.4)。書き込みは、実行のたびにDiscordでロールを再確認する。

### 7.1 `GET /api/circle/status`
```json
{
  "lastSync": { "at": 1796558400, "source": "cron", "ok": true,
                "counts": { "created": 0, "updated": 2, "left": 1, "returned": 0 }, "error": null },
  "syncStale": false,
  "nodeEol": { "major": 26, "eolDate": "2029-04-30", "daysLeft": 870, "level": "ok", "enforced": true },
  "gracePeriod": [ { "displayName": "…", "leftAt": 1796558400, "deleteAt": 1796817600 } ],
  "notifyFailures": [ { "sessionId": "…", "gameId": "…", "gameName": "…", "startAt": 1796558400,
                        "attempts": 3, "error": "discord_403" } ],
  "gmlessGames": [ { "id": "…", "name": "…" } ]
}
```
- `syncStale` は、最後に成功した同期から、36時間以上経っているか。
- `nodeEol` は、ビルドに使われたNode.jsのサポート期限(`level`: `ok` / `warn` / `critical` / `expired`)。`enforced` は、期限後の停止が、有効になっているか(非常用の `NODE_EOL_ENFORCE=off` のときは `false`)。日付が分からないときは `eolDate` と `daysLeft` が `null`。
- `gracePeriod` は、猶予中のユーザー(削除予定日つき)。`notifyFailures` は、通知の失敗一覧(03-data の7章のクエリ)。`gmlessGames` は、GM不在の卓。

### 7.2 `POST /api/circle/sync` ログ○(ドライラン以外)
- **入力**: `{ "dryRun": true }`(任意)。`true` なら、**何も変更せず**、変更の内容だけを返す。
- **出力**: 
```json
{ "dryRun": false,
  "counts": { "created": 0, "updated": 2, "left": 1, "returned": 0 },
  "left": [ "表示名" ], "returned": [], "created": [] }
```
- **動作**: メンバー・ロールの同期(Cronと同じ処理)。**削除は行わない**(猶予切れの削除は、Cronだけ)。Discordの取得に失敗したら、何も変更しない(`discord_error`)。
- **クールダウン**: ドライラン以外は、前回から1分以内なら、429(`cooldown`)。
- 資格を失う人が、5人以上なら、管理用のチャンネルに、人数と名前、削除予定日を投稿する(Cronと同じ)。

### 7.3 `GET /api/circle/logs`
- **クエリ**: `limit`(既定50、最大100)、`before`(カーソル。前のページの `nextCursor` を、そのまま渡す)、`actor`(ユーザーID。Cronは `system`)、`action`(完全一致)、`from`・`to`(日付 `YYYY-MM-DD`。JST。**`to` の日も含む**)。新しい順(同時刻は、IDの降順)。不正なカーソル・日付は、`validation_error`。
```json
{ "items": [ { "id": "…", "at": 1796558400, "actorId": "…", "actorName": "…",
               "action": "game.update", "targetType": "game", "targetId": "…",
               "detail": "{…}", "byAdmin": true, "source": "web" } ],
  "nextCursor": "…" }
```

### 7.4 メンバー
| API | 内容 | ログ |
|---|---|---|
| `GET /api/circle/members?q=&rank=&term=` | メンバー一覧(猶予中の人も含む。名前順、200件まで)。`q`は表示名の部分一致(`%` や `_` は、ただの文字)、`rank`・`term` は一致。`items` は `{ user: UserSummary, discordId, isAdmin, leftAt, createdAt }` | |
| `GET /api/circle/members/:userId` | 詳細。上の項目に加えて、参加している卓(`games: [{ id, name, status, isGm }]`) | |
| `GET /api/circle/members/:userId/schedule?from=&to=` | そのメンバーの予定。出力は4.1と同じ | |
| `PATCH /api/circle/members/:userId/schedule/:date` | そのメンバーの予定を変更。入出力は4.2と同じ(予定のある枠のルールも同じ)。`detail` に変更前後を記録 | ○ |
| `POST /api/circle/members/:userId/logout` | **強制ログアウト**(そのユーザーの全セッションを削除)。**204** | ○ |

- 「復帰」の操作はない。ユーザーの在籍はDiscordが正で、手動で復帰させても、次の同期で上書きされる。誤って外れた場合は、Discord側を直して、手動同期で反映する。

### 7.5 `POST /api/circle/sessions/:sid/notify` ログ○
- 当日通知を、**今すぐ手動で再送**する(通知の失敗の救済)。通知日時や試行回数の上限は、無視する。
- **成功**: `notified_at` を設定し、`notify_error` を空にする。**200** `{ "ok": true }`。
- **エラー**: 当日通知なし(`notify_at` が NULL)の回は `notice_disabled`(409)。通知先が未設定、または開始を過ぎた回は `validation_error`。Discordの失敗は `discord_error`(502、`notify_error` に理由を記録)。

### 7.5.1 `DELETE /api/circle/sessions/:sid/notify` ログ○
- **失敗した通知を、管理トップの一覧から削除する**(送らないと決めたとき)。その回は、**当日通知なし**(`notify_at` を NULL、`notify_error` を空、`notify_attempts` を0)になる。通知は送らない。**204**。
- **エラー**: 回がなければ `not_found`、すでに送信済み・当日通知なしなら `notice_disabled`(409)。操作ログは `session.notify.dismiss`。
- 回を編集すると、通知日時は再計算される(通知を、また有効にできる)。

### 7.4.1 `GET /api/circle/ranks`
- 階級の番号と、**ロールの名前**: `{ "items": [{ "level": 1, "name": "…" }] }`(`RANK_ROLE_MAP` とDiscordのロール名から作る。同じ番号に複数のロールがあれば、`/` でつなぐ)。画面は、**階級を、番号ではなく、この名前で表示する**(メンバーの一覧・詳細、絞り込み)。Discordを呼ぶAPI(1.9)。

### 7.6 ロール付与パネル
**`DISABLE_BOT_ROLES=1`(ロール付与Botを使わない設定)のときは、この節の `/api/circle/role-panels*` と、`/api/circle/discord/*` は、管理者でも404。**

| API | 内容 | ログ |
|---|---|---|
| `GET /api/circle/role-panels` | 一覧(`id`、`channelId`、`messageId`(未送信なら `null`)、`content`、`itemCount`)。新しい順 | |
| `POST /api/circle/role-panels` | 作成。**201**。出力は、詳細(`GET /api/circle/role-panels/:id`)と同じ | ○ |
| `GET /api/circle/role-panels/:id` | 詳細(ボタンの一覧つき) | |
| `PATCH /api/circle/role-panels/:id` | 編集(DBの更新のみ。Discordのメッセージには、送信するまで反映されない)。ボタンは、全部を入れ替える。**送信先のチャンネルを変えたら、`messageId` を `null` に戻す**(前のメッセージは、編集できないため。次の送信で、新しく投稿する。前のメッセージは、手動で削除する) | ○ |
| `DELETE /api/circle/role-panels/:id` | 削除。**既定でDiscordのメッセージも削除**する(ボタンが残らないように。失敗しても、DBの行は削除し、結果を返す)。クエリ `deleteMessage=false` で、メッセージを残せる。**200** `{ "messageDeleted": true / false / null }`(`null` = 削除を試みていない: 未送信、または残す指定) | ○ |
| `POST /api/circle/role-panels/:id/send` | Discordへ送信。`messageId` が未保存なら新規に投稿して保存、あれば、そのメッセージを編集する。ロール付与Botに、そのチャンネルへの投稿権限がなければ、`discord_error`(**応答の `error.reason` に、理由コード `discord_403`**。画面が、文言を出し分けるため。秘密は含まない)。出力は、詳細 | ○ |
| `GET /api/circle/discord/roles` | パネルで選べるロールの一覧(`items: [{ id, name, color }]`。位置の高い順)。**管理者ロール、上位の階級ロール、Botのロール以上のもの、@everyone、連携が管理するロールは、返さない**(下位2つの階級ロールと、期のロールは、返す)。Botのロールの位置は、`DISCORD_APP_ID_ROLES`(Botのユーザー)のロールから求める(**未設定なら、この絞り込みは行わない**) | |
| `GET /api/circle/discord/emojis` | サーバーのカスタム絵文字の一覧(`items: [{ id, name, animated }]`) | |
| `GET /api/circle/discord/channels` | パネルの送信先に選べる、テキストチャンネル(お知らせを含む)の一覧(`items: [{ id, name }]`) | |

- **作成・編集の入力**
```json
{ "channelId": "…", "content": "ロールを選んでください",
  "items": [ { "roleId": "…", "label": "…", "emojiName": "🎲", "emojiId": null, "emojiAnimated": false } ] }
```
  - `items` の順番が、`position` になる。1パネルに最大25個。各ボタンには、**文字か絵文字の、少なくとも一方が必要**(Discordの仕様)。文字は80文字まで。**同じロールを、複数のボタンに使えない**(`role_panel_items` の主キーが `(panel_id, role_id)` のため)。本文は、1〜2000文字。違反は `validation_error`。含まれるロールが使えないものなら、`role_not_allowed`(保存時にサーバーで検証する。画面の選択肢の絞り込みだけに頼らない)。
- Discordを呼ぶAPIは、60秒に5回(1.9)。

---

## 8. Discord Interactions

| パス | 内容 |
|---|---|
| `POST /interactions/main` | 予定管理Bot(`/table`、`/add`、`/remove`、`/end-table`、`/help`、オートコンプリート) |
| `POST /interactions/roles` | ロール付与Bot(ボタンの押下で、ロールの付与・解除) |
| `POST /interactions/dice` | ダイスBot。**別Workerの場合**は、そのWorkerが受ける(同じWorkerに組み込む場合は、このパス) |

**使わないBot**: `DISABLE_BOT_ROLES=1` / `DISABLE_BOT_DICE=1` のBotの `POST /interactions/<bot>` は、署名の検証の前に、404を返す(`06-internals.md` の3.2)。

**共通ルール**
1. **署名の検証を最初に行う**(Ed25519。Discordのアプリケーションごとの公開鍵)。ヘッダーがない、または検証に失敗したら、401で即時に終了する。
2. `PING`(type 1)には、`PONG` で応答する。
3. **`guild_id` が対象のサーバーであること**を確認する。違えば拒否する。
4. **3秒以内に応答する**。時間がかかる処理は、まず「処理中」を返して、後から結果を送る。
5. 返信は、`/add`、`/remove`、`/info`、エラーなどは**本人にだけ見える形**(ephemeral)、`/table`、`/end-table`、`/help`、ダイスの結果は**公開(通知を抑える)**にする(`05-bots.md` の2.1)。
6. 実行者の権限は、リクエストに含まれるロールIDで判定する(管理者ロール、階級ロール)。**Discord APIを呼ばずに判定できる**。
7. コマンドの処理は、Webと同じ `services/` を呼ぶ(`/table` は卓の作成、`/add` は回の確定、`/remove` は回の取消、`/end-table` は卓の終了)。Webにだけある操作(限定の回の作成など)は、コマンドにしない。
8. Webにまだ行がない人(初めてコマンドを使う人)は、リクエストの情報から、`users` の行を自動で作る(利用資格があれば)。
9. コマンドの一覧、引数、エラーの文言は、`05-bots.md`。

---

## 9. 操作ログの `action` 一覧

| `action` | 対象(`target_type`) | 実行元(`source`) | 備考 |
|---|---|---|---|
| `game.create` | `game` | web / discord | |
| `game.update` | `game` | web / discord | 名前、状態、通知先、GMの変更(Discordからは、`/end-table` による終了)。`detail` に変更前後 |
| `game.delete` | `game` | web | `detail` に卓名 |
| `game.members.update` | `game` | web | `detail` に追加・削除した人 |
| `session.create` | `session` | web / discord | |
| `session.update` | `session` | web | 参加者の変更も含む |
| `session.delete` | `session` | web / discord | `detail` に卓名と日時 |
| `session.notify.resend` | `session` | web | 管理者のみ |
| `session.notify.dismiss` | `session` | web | 失敗した通知の削除。管理者のみ |
| `schedule.admin_update` | `user` | web | 管理者による、他人の予定の変更 |
| `user.force_logout` | `user` | web | |
| `user.password.set` / `remove` | `user` | web | ID/Passの設定・変更・解除。`detail` はなし(パスワードもハッシュも、記録しない) |
| `members.sync` | `system` | cron / web | 件数。資格喪失が5人以上なら、その名前 |
| `members.purge` | `system` | cron | 削除したユーザー・予定・卓・ダイス設定などの件数 |
| `node.eol.notice` | `system` | cron | Node.jsのEOLが近づいたときの、管理用チャンネルへの通知(しきい値ごとに1回)。`detail` にしきい値 |
| `rolepanel.create` / `update` / `delete` / `send` | `role_panel` | web | |

`by_admin` は、**管理者の権限で実行した操作**(そのAPIの権限が「GM・管理者」で、実行者がGMでない場合を含む)に付ける。Cronの実行者は `actor_id = 'system'`。

---

## 10. 実装の順序との対応

| 段階 | このAPI |
|---|---|
| ① ログインと同期 | 3章(`auth/*`、`me`)、5.9 `users/options`、7.2 `sync` |
| ② 予定入力 | 4章、3.5 `home` |
| ③ 卓と回 | 5章、6章(通知の送信を除く)、6.6 `calendar`、5.8 `availability`。③では、通知先の検証(`invalid_notify_channel`)は、ID(数字)の形式の確認だけで、通知の結果(`notice`)は、常に `skipped`(④で、Discordでの検証と、通知の送信を実装した) |
| ④ 通知 | 5.10 `forum-threads`、6章の通知、通知のCron、7.5 `notify` |
| ⑤ Bot | 8章 `/interactions/*`(パネルのボタンの処理を含む) |
| ⑥ 管理画面 | 7.1・7.3・7.4、7.6 ロール付与パネルの管理、Node.jsのEOLの警告・停止 |
| ⑦ UIの改善 | なし |
| ⑧ ID/Pass認証 | 3.3.1 `POST /api/auth/password`、4.5 `/api/me/password` |

### ファイルとの対応(`06-internals.md` の構成と合わせる)
| ファイル | 内容 |
|---|---|
| `routes/auth.ts` | 3.1〜3.3 |
| `routes/me.ts` | 3.4、4章 |
| `routes/home.ts` | 3.5 |
| `routes/games.ts` | 5章(5.9・5.10を除く)、6章(6.6を除く) |
| `routes/calendar.ts` | 6.6 |
| `routes/users.ts` | 5.9 |
| `routes/discord.ts` | 5.10 |
| `routes/circle.ts` | 7章(`/api/circle/*` の全体に管理者のミドルウェア) |
| `interactions/` | 8章 |
