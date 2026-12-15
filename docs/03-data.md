# 03. データ設計

| 項目 | 内容 |
|---|---|
| 目的 | データベース(Cloudflare D1)の構造、制約、データのライフサイクルを定める |
| 対象読者 | バックエンド実装者、AIコーディングツール |
| 最終更新 | 2026-12-09 |
| 版 | 2026-12-12 |

---

## 1. 設計方針

1. **DBはCloudflare D1(SQLite)**。Workerのバインディング名は `DB`。
2. **スキーマの管理者はメインのプロジェクトだけ**。ダイスBot(別Worker)も同じD1を参照するが、マイグレーションは実行しない。
3. **Discordが正**。`users` の `is_admin` / `rank_level` / `term` は、Discordのロールから同期するキャッシュで、Webからは編集しない。
4. **`users` には利用資格のある人だけが行を持つ**。利用資格 = サーバーのメンバー かつ 階級ロールを持つ(管理者ロールの人は階級なしでも可)。
5. **秘密情報はDBに保存しない**。DiscordのOAuthトークンは保存せず、セッションIDは生の値ではなくハッシュだけを保存する。
6. **整合性はDBの制約(CHECK・外部キー)で担保し、アプリ側でも検証する**。制約違反は、アプリのバグの早期発見にも使う。
7. **無料枠を意識する**。行数が少ないテーブルには、インデックスを張らない。一覧系は必ず期間や件数で絞る。書き込みは、ユーザーの操作時と、Cronの同期時だけ。

### データ量と無料枠の見積もり(目安)

| テーブル | 最大行数の目安 | 根拠 |
|---|---|---|
| `users` | 100 | 利用者は多くて50人程度 |
| `user_schedules` | 約7,000 | 75人 × 約92日(過去1か月 + 今日〜翌月末) |
| `games` / `game_members` | 50 / 300 | |
| `game_sessions` | 数百 | 卓の終了から半年で削除 |
| `audit_logs` | 数千 | 90日で削除 |

合計しても数MBで、D1の無料枠(1つのDBが500MB、アカウント全体で5GB、読み取り500万行/日、書き込み10万行/日)に対して、余裕がある。

### D1の制約と設計への影響(無料プラン)
公式ドキュメント(2026年8月時点)に基づく。実装前に、最新の値を確認する。

| 制約 | 値 | 設計への影響 |
|---|---|---|
| 1回のWorker実行(HTTPリクエスト、Cron)あたりのD1クエリ数 | 50 | 1回の処理で発行するクエリを少なくする。一括処理は、`json_each` を使って1文にまとめる。`db.batch()` の中の文が、この数に数えられるかは明記がないので、**最悪の場合でも、1回の実行で50文に収める** |
| 1つのクエリのバインド数 | 100 | `IN (?, ?, …)` を使わず、JSON配列を1つバインドして `json_each` で展開する |
| SQL文1つの長さ | 100KB | 一括処理の文でも、この範囲に収める(75人分のJSONは、数KB) |
| `LIKE` のパターン | 50バイト | 検索語は短く制限する(日本語は1文字3バイト。12文字まで) |
| 同時に開ける接続 | 6 | 1回の処理内で、並列に発行するクエリは6本まで |
| データベース1つの大きさ | 500MB | 数MBの見積もりに対して十分 |

- `db.batch()` は、複数の文を1回の呼び出しで実行する。**途中で失敗すると、全体が取り消される**(公式の説明)。複数の表にまたがる更新(ユーザーとログイン手段の同時作成など)は、必ず `db.batch()` を使う。
- 一括の書き込みは、`INSERT … SELECT … FROM json_each(?1) WHERE true ON CONFLICT … DO UPDATE` の形にする。バインドは、JSON文字列1つで済む(SQLiteの仕様で、`INSERT … SELECT` と `ON CONFLICT` を併用するときは、`WHERE true` が必要)。


---

## 2. 規約

### 2.1 ID
- **内部ID**は `TEXT`。`crypto.randomUUID()` で生成する(時刻順が必要になったら、ULIDを検討)。
- **DiscordのID**(ユーザー、ロール、チャンネル、メッセージ)は、`TEXT` で保存する。数値にするとJavaScriptで精度が失われる。
- **セッションID**(`auth_sessions.id`)は、Cookieに入れる32バイトの乱数の **SHA-256(16進)**。生の値は保存しない。

### 2.2 日時
- 時刻(`*_at`)は、**UTCのUNIX秒**(`INTEGER`)。
- 日付(`date`)は、**JSTの `'YYYY-MM-DD'`**(`TEXT`)。
- JSTへの変換は、アプリでは `shared/` のJST用の関数だけを使う。SQLの中で変換するときは、`strftime(..., 'unixepoch', '+9 hours')` を使う(日本は夏時間がない)。
- 通知時刻(`notify_at`)は、1時間単位(UTCの3600の倍数)。JSTはUTC+9なので、JSTの正時でもある。

### 2.3 真偽値・列挙
- 真偽値は `INTEGER` の0/1(`CHECK (col IN (0, 1))`)。
- 列挙は `TEXT` + `CHECK`。ただし、**将来値が増える可能性が高いものには、`CHECK` を付けない**(例: `auth_identities.provider`)。SQLiteは、`CHECK` の変更にテーブルの再作成が必要になるため。値の検証は、アプリ側で行う。

### 2.4 NULLの意味
NULLの意味は、列ごとに固定する。曖昧なNULLは作らない。

| 列 | NULLの意味 |
|---|---|
| `users.left_at` | 在籍中 |
| `users.rank_level` | 階級なし(管理者のみ許可) |
| `users.term` | 期のロールを持っていない |
| `user_schedules.*_status` | 未入力 |
| `games.gm_user_id` | GM不在(GMのユーザーが削除された) |
| `games.notify_channel_id` | 通知先が未設定(通知の処理は行わない) |
| `game_sessions.notify_at` | 当日通知を行わない |

### 2.5 命名
- テーブル名は**複数形**のスネークケース、列名はスネークケース。
- インデックスは `idx_<テーブル>_<列>`、一意インデックスは `uq_<テーブル>_<列>`。

### 2.6 外部キー
- D1は、外部キー制約を**常に有効**にして動作する(`PRAGMA foreign_keys = on` と同じ)。ユーザーの設定では変更できない。
- 子のテーブルは `ON DELETE CASCADE`、`games.gm_user_id` だけは `ON DELETE SET NULL`。ユーザーや卓を削除すると、関連する行が自動で消えるので、削除処理が単純になる。
- スキーマ変更でテーブルの再作成が必要なときは、`PRAGMA defer_foreign_keys = on` を使う(9章)。

---

## 3. ER図

```mermaid
erDiagram
  users ||--o{ auth_identities : "ログイン手段"
  users ||--o{ auth_sessions : "セッション"
  users ||--o{ user_schedules : "個人の予定"
  users ||--o{ game_members : "参加"
  users |o--o{ games : "GM"
  games ||--o{ game_members : "メンバー"
  games ||--o{ game_sessions : "回"
  game_sessions ||--o{ session_members : "限定の参加者"
  game_members ||--o{ session_members : "卓のメンバーである"
  role_panels ||--o{ role_panel_items : "ボタン"
```

外部キーを持たないテーブル: `audit_logs`(退会後も残すため)、`dice_user_settings`(ユーザー行を持たない人の設定もあるため)。

---

## 4. テーブル定義

### 4.1 `users`
利用資格のある人だけが行を持つ。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `id` | TEXT | 不可 | 内部ID(主キー) |
| `discord_id` | TEXT | 不可 | DiscordのユーザーID(一意) |
| `display_name` | TEXT | 不可 | ニックネーム > グローバル表示名 > ユーザー名 の順に採用。同期で更新 |
| `avatar` | TEXT | 可 | アイコンのハッシュ。NULLなら既定のアイコン |
| `rank_level` | INTEGER | 可 | 階級(1以上の整数、**大きいほど上位**。現在は1〜4)。管理者のみNULL可 |
| `term` | INTEGER | 可 | 期の数字(例: 24)。西暦には換算しない |
| `is_admin` | INTEGER | 不可 | 管理者ロールの有無(既定0) |
| `left_at` | INTEGER | 可 | 脱退・資格喪失を検知した時刻。猶予の起点 |
| `created_at` | INTEGER | 不可 | 作成時刻 |

- **制約**: `rank_level IS NOT NULL OR is_admin = 1`(階級なしは管理者のみ)。
- **ルール**
  - `is_admin` / `rank_level` / `term` は、同期とログイン時に、Discordのロールから更新する。Webからは編集できない。
  - 期のロール名のパターンは、変数(`TERM_ROLE_PREFIX` / `TERM_ROLE_SUFFIX`)で指定する。数字だけを保存する。
  - ログインとAPIは、`left_at IS NULL` を条件にする。
  - 資格を失ったら `left_at` を設定する(猶予の開始)。資格が戻ったら `NULL` に戻す。
  - **削除は、同期のCronだけが行う**(猶予の3日後)。手動同期は削除しない。
- **インデックス**: なし(最大約100行)。

### 4.2 `auth_identities`
ログイン手段。`'discord'` と `'password'`(ID/Pass)。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `id` | TEXT | 不可 | 主キー |
| `user_id` | TEXT | 不可 | `users.id`(CASCADE) |
| `provider` | TEXT | 不可 | `'discord'`、`'password'`(`CHECK` なし) |
| `provider_key` | TEXT | 不可 | Discordなら `discord_id`、passwordならログインID |
| `secret_hash` | TEXT | 可 | Discordなら常にNULL。passwordはハッシュ値 |
| `created_at` | INTEGER | 不可 | |

- **制約**: `UNIQUE (provider, provider_key)`、`UNIQUE (user_id, provider)`。
- **ルール**: ユーザーの作成と同じ操作(`db.batch`)で、`'discord'` の行を作る。`'password'` の行は、ログイン中のユーザーが、自分の分だけ、設定・変更・解除する(`provider_key` は、小文字のログインID。`secret_hash` は、`pbkdf2-sha256$反復回数$salt$hash`。`06-internals.md` の5.5)。

### 4.3 `auth_sessions`

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `id` | TEXT | 不可 | Cookieのトークンの SHA-256(16進) |
| `user_id` | TEXT | 不可 | `users.id`(CASCADE) |
| `created_at` | INTEGER | 不可 | |
| `expires_at` | INTEGER | 不可 | 作成から30日。延長しない |

- **インデックス**: `idx_auth_sessions_user`(強制ログアウトで、その人の全セッションを消す)、`idx_auth_sessions_expires`(期限切れの掃除)。
- **ルール**: ログインのたびに新しいIDを発行し、Cookieにすでにあるセッションは削除する。複数の端末で同時にログインできる。

### 4.4 `user_schedules`(個人の予定)
日付 × 昼/夜の、個人の予定。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `user_id` | TEXT | 不可 | `users.id`(CASCADE) |
| `date` | TEXT | 不可 | JSTの `'YYYY-MM-DD'` |
| `day_status` | TEXT | 可 | `'ok'` / `'ng'` / NULL(未入力) |
| `day_note` | TEXT | 可 | 昼のメモ(1〜50文字) |
| `night_status` | TEXT | 可 | `'ok'` / `'ng'` / NULL |
| `night_note` | TEXT | 可 | 夜のメモ(1〜50文字) |

- **主キー**: `(user_id, date)`。期間検索は、この主キーで足りる。
- **制約**: 4項目がすべて空の行は持てない(`CHECK`)。**4項目がすべて空になる更新は、行の削除として扱う**。メモは、空文字ではなくNULLで表す。
- **ルール**
  - 記号(×△○◎)は、保存しない。画面での表示と入力だけに使う: ×=(昼ng, 夜ng)、△=(昼ng, 夜ok)、○=(昼ok, 夜ng)、◎=(昼ok, 夜ok)。
  - 予定のある枠(確定済みの回がある枠)は、保存値を書き換えず、**表示のときに上書き**する(ロール)。サーバーも、その枠を `ok` にする更新は無視する。回が取り消されたら、元の入力に戻る。
  - 入力できる範囲は、今日〜翌月末(アプリで検証)。過去は入力できない。
  - メモは、同じサービスにログインしている全員に見える(画面にも明記する)。

### 4.5 `games`(卓)

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `id` | TEXT | 不可 | 主キー |
| `name` | TEXT | 不可 | 卓の名前(1〜50文字) |
| `gm_user_id` | TEXT | 可 | GM(`users.id`、**SET NULL**)。NULL = GM不在 |
| `status` | TEXT | 不可 | `'active'`(進行中) / `'ended'`(終了) |
| `notify_channel_id` | TEXT | 可 | 通知先(フォーラムのスレッドID)。NULL = 未設定 |
| `ended_at` | INTEGER | 可 | 終了にした時刻。削除の起点 |
| `created_at` | INTEGER | 不可 | |

- **制約**
  - `status = 'ended'` のときだけ `ended_at` を持つ(`CHECK`)。
  - `notify_channel_id` に、一意制約は付けない。**複数の卓が、同じスレッドを通知先として共有できる**(同時並行の卓、終了した卓のスレッドの使い回し)。スレッドから卓を引くための、部分インデックス `idx_games_notify_channel` だけを持つ。
- **ルール**
  - GMは、`game_members` にも必ず含める。
  - `gm_user_id` がNULLの卓は、管理画面に「GM不在の卓」として出し、管理者が後任を指定する。
  - 終了した卓は、通知と予定の対象から外す。**終了から180日(半年)** で削除する。
  - 通知先が未設定の卓では、通知の処理自体を行わない。
  - **スレッドから卓を特定する処理**(Discordの `/add` など)は、**進行中の卓だけ**を候補にする。終了した卓は、同じスレッドを持っていても候補にならない。候補は、実行者がGMの卓(管理者はすべて)に絞る。複数残ったときは、卓を選ばせる(05-bots)。
  - 同じスレッドに複数の卓の通知が届くので、**通知の文面に卓名を含める**(書式は 01-functional で確定)。

### 4.6 `game_members`
卓のメンバー。GMも含める。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `game_id` | TEXT | 不可 | `games.id`(CASCADE) |
| `user_id` | TEXT | 不可 | `users.id`(CASCADE) |

- **主キー**: `(game_id, user_id)`。**インデックス**: `idx_game_members_user`(自分の卓の検索)。
- **ルール**: メンバーの追加・削除は、GMと管理者ができる。GMは外せない。

### 4.7 `game_sessions`(回)
**確定済みの回だけ**を持つ(調整中の状態はない。合意はDiscordで行う)。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `id` | TEXT | 不可 | 主キー |
| `game_id` | TEXT | 不可 | `games.id`(CASCADE) |
| `date` | TEXT | 不可 | 開始日(JST)。`start_at` から導かれる |
| `day_or_night` | TEXT | 不可 | `'day'` / `'night'`。`start_at` から導かれる |
| `start_at` | INTEGER | 不可 | 開始日時。既定は昼13:00 / 夜21:00(JST)。GMが変更できる |
| `audience` | TEXT | 不可 | `'all'`(卓のメンバー全員)/ `'selected'`(`session_members` の人) |
| `notify_at` | INTEGER | 可 | 当日通知の日時。1時間単位 |
| `notified_at` | INTEGER | 可 | 当日通知の送信完了時刻 |
| `notify_attempts` | INTEGER | 不可 | 通知の試行回数(最大3)。**0 = まだ試していない**(通知なしの意味ではない) |
| `notify_error` | TEXT | 可 | 直近の失敗の理由コード |
| `created_at` | INTEGER | 不可 | |

- **制約**
  - `UNIQUE (game_id, date, day_or_night)`: 同じ卓の同じ日・昼夜に、回は1つだけ。
  - `date` は、`start_at` のJST日付と一致する(`CHECK`)。
  - `day_or_night` は、`start_at` のJST時刻が19:00以降なら `'night'`、それ以外は `'day'`(`CHECK`)。
  - `notify_at` は、3600の倍数(`CHECK`)。
  - `notify_at` がNULLの回(当日通知なし)は、通知の状態(`notified_at`、`notify_attempts`、`notify_error`)を持てない(`CHECK`)。
  - `UNIQUE (id, game_id)`: `session_members` の複合外部キーのため。
- **インデックス**: 一意インデックス `(game_id, date, day_or_night)` が、「卓の次の回」の検索を兼ねる。`idx_game_sessions_date`(カレンダー)。`idx_game_sessions_due`(通知の対象。未送信で `notify_at` がある行だけの部分インデックス)。
- **当日通知の状態**: 「通知しない」は、**`notify_at` がNULL**で表す。`notify_attempts = 0` は「まだ試していない」で、送信待ちの回も0なので、通知なしの印にはならない。

  | 状態 | `notify_at` | `notified_at` | `notify_attempts` | `notify_error` |
  |---|---|---|---|---|
  | 当日通知なし(GMが「通知しない」を選んだ。または確定時点で通知時刻が過去) | NULL | NULL | 0 | NULL |
  | 送信待ち | 値あり | NULL | 0 | NULL |
  | 再試行待ち | 値あり | NULL | 1〜2 | 理由コード |
  | 失敗(上限) | 値あり | NULL | 3 | 理由コード |
  | 送信済み | 値あり | 値あり | 1以上 | NULL |

- **ルール**
  - GMが当日通知を止めたいときは、回の作成・編集のモーダルで通知時刻を「通知しない」にする(`notify_at` をNULLにする)。いつでも切り替えられる。
  - `start_at` を変更したら、`date` と `day_or_night` も、同じ更新で再計算する。さらに、`notify_at` を再計算し、`notified_at`・`notify_attempts`・`notify_error` をリセットする。
  - **`notify_at` の計算は、8章**。確定の時点で `notify_at` が過去なら、NULL(当日通知なし。確定の通知だけ)。
  - 確定・変更・取消の通知は、操作の中で即時に送る(この表の通知用の列は、当日通知だけに使う)。
  - 回の取消は、行の削除。履歴は持たない(操作ログに残る)。

### 4.8 `session_members`(限定の参加者)
`audience = 'selected'` の回の参加者。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `session_id` | TEXT | 不可 | `game_sessions.id` |
| `game_id` | TEXT | 不可 | その回の卓。複合外部キーのために持つ |
| `user_id` | TEXT | 不可 | 参加者 |

- **主キー**: `(session_id, user_id)`。**インデックス**: `idx_session_members_user`。
- **外部キー**(どちらもCASCADE)
  - `(session_id, game_id)` → `game_sessions(id, game_id)`: 回と卓の対応が、必ず一致する。
  - `(game_id, user_id)` → `game_members(game_id, user_id)`: **卓のメンバーでない人は入れられず、卓から外れた人は自動で外れる**。
- **ルール(アプリ側)**: GMは必ず含める(外せない)。`audience = 'selected'` の回には、最低1行(GM)を持つ。`audience = 'all'` の回では、行を持たない(参加者は、その時点の `game_members` 全員)。
- **見え方**: 限定の回の存在と、日時、参加者は、ログインしている全員に見える(秘匿するのは卓の内容で、予定ではない)。限定の回の影響は、予定のロック、確定時の警告、通知のメンション、「次の予定」の対象だけ。

### 4.9 `audit_logs`(操作ログ)

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `id` | TEXT | 不可 | 主キー |
| `actor_id` | TEXT | 不可 | `users.id`、またはCronの `'system'`。**外部キーなし** |
| `actor_name` | TEXT | 不可 | 記録時点の表示名 |
| `action` | TEXT | 不可 | 例: `'game.update'`、`'members.sync'` |
| `target_type` | TEXT | 不可 | 対象の種類 |
| `target_id` | TEXT | 不可 | 対象のID |
| `detail` | TEXT | 可 | 変更点の要約(短いJSON文字列。数百バイト以内) |
| `by_admin` | INTEGER | 不可 | 管理者としての操作か |
| `source` | TEXT | 不可 | `'web'` / `'discord'` / `'cron'` |
| `created_at` | INTEGER | 不可 | |

- **インデックス**: `idx_audit_logs_created`、`idx_audit_logs_actor`。閲覧は、新しい順で、必ず `LIMIT` を付ける。
- **記録する**: 管理者による他人のデータの編集、GMによる卓・回の作成・編集・削除・メンバー変更、Bot操作(ロール付与パネルの作成・送信など)、同期の結果(新規・更新・資格喪失・復帰の件数。資格喪失が5人以上なら、その名前)、削除の実行。
- **記録しない**: 自分の予定の編集(頻度が高く、調べる価値が低い)。
- **ルール**: 90日で削除する。削除された対象の名前や、削除前の要約は、`detail` に入れて残す。`'system'` の `actor_name` は `'システム'` とする。

### 4.10 `dice_user_settings`
ダイスBotの、ユーザーごとの既定のシステム。

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `discord_id` | TEXT | 不可 | 主キー。`users` には依存しない |
| `game_system` | TEXT | 不可 | BCDiceの**システムID**(例: `SwordWorld2.5`) |
| `updated_at` | INTEGER | 不可 | |

- **ルール**
  - 保存するのは**ID**。ローダーの設定に使うクラス名(`SwordWorld2_5`)とは別物。
  - 対応していないIDが保存されていたら、`DiceBot`(汎用)として扱い、本人にだけ見える形で知らせる。
  - 同期のCronで、「現在のサーバーのメンバー一覧にいない `discord_id`」の行を削除する(メンバー一覧の取得に成功したときだけ)。
  - ダイスBotのWorkerにも、同じD1をバインドする。テーブルの定義は、メインのプロジェクトの `migrations/` に置く。

### 4.11 `role_panels` / `role_panel_items`(ロール付与パネル)

`role_panels`

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `id` | TEXT | 不可 | 主キー |
| `channel_id` | TEXT | 不可 | 送信先のチャンネル |
| `message_id` | TEXT | 可 | 送信後に保存。NULL = 未送信 |
| `content` | TEXT | 不可 | メッセージ本文(1〜2000文字) |
| `created_at` / `updated_at` | INTEGER | 不可 | |

`role_panel_items`

| 列 | 型 | NULL | 説明 |
|---|---|---|---|
| `panel_id` | TEXT | 不可 | `role_panels.id`(CASCADE) |
| `role_id` | TEXT | 不可 | 付与するロールのID |
| `label` | TEXT | 可 | ボタンの文字 |
| `emoji_name` | TEXT | 可 | Unicode絵文字、またはカスタム絵文字の名前 |
| `emoji_id` | TEXT | 可 | カスタム絵文字のID(Unicodeならなし) |
| `emoji_animated` | INTEGER | 不可 | 0/1 |
| `position` | INTEGER | 不可 | 並び順(パネル内で一意) |

- **主キー**: `(panel_id, role_id)`。
- **ルール(アプリ側)**: 1パネルに最大25個(ボタンの上限。セレクトメニューを併用するなら、それ以上も可)。管理者ロール、上位の階級ロール(下位2つを除く)、Botのロール以上のロールは、保存時に拒否する(下位2つの階級ロールと、期のロールは、許可する)。パネルの操作は、管理者だけ。作成・編集・送信は、操作ログに記録する。

---

## 5. 完全なDDL(`migrations/0001_init.sql`)

実装時に、そのまま `migrations/0001_init.sql` として保存する。以後のスキーマ変更は、新しいマイグレーションを追加し、**この章も、現在のスキーマに合わせて更新する**。このDDLは、SQLiteで実行して、制約と、7章の主要なクエリの動作を確認済み。

```sql
-- 0001_init.sql
-- 予定管理システム 初期スキーマ(Cloudflare D1 / SQLite)
-- 規約: ID は TEXT、日時は UTC の UNIX 秒(INTEGER)、日付 date は JST の 'YYYY-MM-DD'

-- ============================================================
-- 認証・ユーザー
-- ============================================================

-- 利用資格のある人だけが行を持つ。is_admin / rank_level / term は Discord のロールから同期するキャッシュ
CREATE TABLE users (
  id           TEXT PRIMARY KEY,                     -- 内部ID(crypto.randomUUID())
  discord_id   TEXT NOT NULL UNIQUE,                 -- Discord のユーザーID(文字列)
  display_name TEXT NOT NULL,                        -- ニックネーム > グローバル表示名 > ユーザー名
  avatar       TEXT,                                 -- アイコンのハッシュ(NULL = 既定アイコン)
  rank_level   INTEGER CHECK (rank_level >= 1),      -- 階級(大きいほど上位。現在は1〜4)。管理者のみ NULL 可
  term         INTEGER CHECK (term > 0),             -- 期(数字のみ)。ロールが無ければ NULL
  is_admin     INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  left_at      INTEGER,                              -- NULL = 在籍中。値あり = 脱退・資格喪失を検知した時刻(猶予の起点)
  created_at   INTEGER NOT NULL,
  CHECK (rank_level IS NOT NULL OR is_admin = 1)
);

-- ログイン手段。現在は 'discord' のみ。将来 'password' を追加できる(provider には CHECK を付けない)
CREATE TABLE auth_identities (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider     TEXT NOT NULL,
  provider_key TEXT NOT NULL,                        -- discord なら discord_id、password ならログインID
  secret_hash  TEXT,                                 -- discord なら NULL
  created_at   INTEGER NOT NULL,
  UNIQUE (provider, provider_key),
  UNIQUE (user_id, provider)
);

-- ログインセッション。id は Cookie のトークンの SHA-256(16進)。生のトークンは保存しない
CREATE TABLE auth_sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_auth_sessions_user    ON auth_sessions(user_id);
CREATE INDEX idx_auth_sessions_expires ON auth_sessions(expires_at);

-- ============================================================
-- 個人の予定(日付 × 昼/夜)
-- ============================================================

-- 状態: 'ok' / 'ng' / NULL(未入力)。4項目がすべて空の行は持たない(行ごと削除する)
CREATE TABLE user_schedules (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date         TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  day_status   TEXT CHECK (day_status   IN ('ok', 'ng')),
  day_note     TEXT CHECK (day_note   IS NULL OR length(day_note)   BETWEEN 1 AND 50),
  night_status TEXT CHECK (night_status IN ('ok', 'ng')),
  night_note   TEXT CHECK (night_note IS NULL OR length(night_note) BETWEEN 1 AND 50),
  PRIMARY KEY (user_id, date),
  CHECK (day_status IS NOT NULL OR day_note IS NOT NULL
         OR night_status IS NOT NULL OR night_note IS NOT NULL)
);

-- ============================================================
-- 卓・回
-- ============================================================

CREATE TABLE games (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
  gm_user_id        TEXT REFERENCES users(id) ON DELETE SET NULL,   -- NULL = GM不在(GMが削除された)
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  notify_channel_id TEXT,                                           -- 通知先(フォーラムのスレッドID)。NULL = 未設定
  ended_at          INTEGER,                                        -- 終了にした時刻(削除の起点)
  created_at        INTEGER NOT NULL,
  CHECK ((status = 'ended') = (ended_at IS NOT NULL))
);
-- 1つのスレッドを複数の卓が共有できる(同時並行・終了後の使い回し)。スレッドから卓を引くための索引
CREATE INDEX idx_games_notify_channel ON games(notify_channel_id)
  WHERE notify_channel_id IS NOT NULL;

-- GM も含める
CREATE TABLE game_members (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX idx_game_members_user ON game_members(user_id);

-- 確定済みの回のみ(調整中の状態は持たない)
CREATE TABLE game_sessions (
  id              TEXT PRIMARY KEY,
  game_id         TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  date            TEXT NOT NULL,                  -- 開始日(JST)。start_at から導かれる(CHECK で保証)
  day_or_night    TEXT NOT NULL CHECK (day_or_night IN ('day', 'night')),  -- 19:00以降が夜、それ以外が昼
  start_at        INTEGER NOT NULL,               -- 開始日時。既定は昼13:00 / 夜21:00(JST)
  audience        TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'selected')),
  notify_at       INTEGER CHECK (notify_at IS NULL OR notify_at % 3600 = 0),  -- 当日通知の日時(1時間単位)。NULL = 当日通知なし
  notified_at     INTEGER,                        -- 当日通知の送信完了時刻
  notify_attempts INTEGER NOT NULL DEFAULT 0 CHECK (notify_attempts >= 0),  -- 試行回数。0 = まだ試していない(通知なしではない)
  notify_error    TEXT,                           -- 直近の失敗の理由コード
  created_at      INTEGER NOT NULL,
  UNIQUE (game_id, date, day_or_night),
  UNIQUE (id, game_id),                           -- session_members の複合外部キー用
  -- 当日通知なし(notify_at が NULL)の回は、通知の状態(送信済み・試行・エラー)を持たない
  CHECK (notify_at IS NOT NULL OR (notified_at IS NULL AND notify_attempts = 0 AND notify_error IS NULL)),
  CHECK (date = strftime('%Y-%m-%d', start_at, 'unixepoch', '+9 hours')),
  CHECK ((day_or_night = 'night')
         = (CAST(strftime('%H', start_at, 'unixepoch', '+9 hours') AS INTEGER) >= 19))
);
CREATE INDEX idx_game_sessions_date       ON game_sessions(date);
CREATE INDEX idx_game_sessions_due        ON game_sessions(notify_at)
  WHERE notified_at IS NULL AND notify_at IS NOT NULL;

-- audience = 'selected' の回の参加者。卓のメンバーでなくなった人は自動で外れる
CREATE TABLE session_members (
  session_id TEXT NOT NULL,
  game_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  PRIMARY KEY (session_id, user_id),
  FOREIGN KEY (session_id, game_id) REFERENCES game_sessions(id, game_id) ON DELETE CASCADE,
  FOREIGN KEY (game_id, user_id)    REFERENCES game_members(game_id, user_id) ON DELETE CASCADE
);
CREATE INDEX idx_session_members_user ON session_members(user_id);

-- ============================================================
-- 操作ログ
-- ============================================================

-- 退会後も残すため、ユーザーへの外部キーは張らない
CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT NOT NULL,                  -- users.id、または 'system'(Cron)
  actor_name  TEXT NOT NULL,                  -- 記録時点の表示名
  action      TEXT NOT NULL,                  -- 例: 'game.update'
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  detail      TEXT,                           -- 変更点の要約(短い JSON 文字列)
  by_admin    INTEGER NOT NULL DEFAULT 0 CHECK (by_admin IN (0, 1)),
  source      TEXT NOT NULL CHECK (source IN ('web', 'discord', 'cron')),
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX idx_audit_logs_actor   ON audit_logs(actor_id, created_at);

-- ============================================================
-- Bot
-- ============================================================

-- ダイスBot(別Worker)が参照する。ユーザー行を持たない人の設定もあるため discord_id をキーにする
CREATE TABLE dice_user_settings (
  discord_id  TEXT PRIMARY KEY,
  game_system TEXT NOT NULL,                  -- BCDice のシステムID(例: 'SwordWorld2.5')
  updated_at  INTEGER NOT NULL
);

-- ロール付与パネル
CREATE TABLE role_panels (
  id         TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_id TEXT,                            -- 送信後に保存(NULL = 未送信)
  content    TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE role_panel_items (
  panel_id       TEXT NOT NULL REFERENCES role_panels(id) ON DELETE CASCADE,
  role_id        TEXT NOT NULL,
  label          TEXT,
  emoji_name     TEXT,                        -- Unicode絵文字、またはカスタム絵文字の名前
  emoji_id       TEXT,                        -- カスタム絵文字のIDのみ
  emoji_animated INTEGER NOT NULL DEFAULT 0 CHECK (emoji_animated IN (0, 1)),
  position       INTEGER NOT NULL CHECK (position >= 0),
  PRIMARY KEY (panel_id, role_id),
  UNIQUE (panel_id, position)
);
```

---

## 6. データのライフサイクル

| データ | 作成 | 更新 | 削除 |
|---|---|---|---|
| `users` | ログイン時(資格あり)、同期 | ログイン時、同期 | 資格喪失で `left_at` を設定 → **3日後に同期Cronが削除** |
| `auth_sessions` | ログイン | なし | ログアウト、強制ログアウト、資格喪失、期限切れ(毎日のCron) |
| `user_schedules` | 本人(管理者も可)が入力 | 本人(管理者も可) | 全項目が空になったとき、日付から1か月経過(Cron) |
| `games` | Web、Discordの `/table` | GM・管理者 | GM・管理者の操作、終了から180日(Cron) |
| `game_members` | GM・管理者 | |  卓・ユーザーの削除でCASCADE、GM・管理者の操作 |
| `game_sessions` | 確定(Web、Discordの `/add`) | GM・管理者 | 取消、卓の削除でCASCADE |
| `session_members` | Webで限定の回を作成・編集 | 同左 | 回・卓のメンバーの削除でCASCADE |
| `audit_logs` | 対象の操作ごと | なし | 90日(Cron) |
| `dice_user_settings` | `/setdice` | `/setdice` | メンバーでなくなった人の分を、同期のCronが削除 |
| `role_panels` / `_items` | 管理者 | 管理者 | 管理者 |

### 保持期間のまとめ

| 対象 | 期間 |
|---|---|
| 退会・資格喪失後のユーザー情報 | 3日(猶予) |
| 個人の予定(過去分) | 日付から1か月 |
| 終了した卓(回・メンバー情報を含む) | 終了から180日(半年) |
| 操作ログ | 90日 |
| ログインセッション | 30日 |

削除は、**毎日3:00(JST)の同期Cron**が行う。同期が失敗した日(Discordの取得エラーなど)は、削除も行わない。

---

## 7. 主要クエリとインデックス

SQLは `db/` の関数に集約する。ユーザー入力は、必ずバインドして渡す(文字列を連結しない)。`?1` などは、バインドする値。
IDの一覧で絞るときは、バインド数の上限(100)を避けるため、JSON配列を1つバインドする。
```sql
SELECT * FROM users WHERE id IN (SELECT value FROM json_each(?1));   -- ?1 = '["id1","id2",…]'
```

### セッションの検証(全APIで実行)
```sql
SELECT u.*
FROM auth_sessions s JOIN users u ON u.id = s.user_id
WHERE s.id = ?1 AND s.expires_at > ?2 AND u.left_at IS NULL;
```
主キーで引く。Cookieがない、形式が不正なリクエストは、この問い合わせの前に拒否する。

### スレッドから進行中の卓を引く(Discordの `/add` など)
同じスレッドを複数の卓が共有できるため、結果は0件、1件、複数件になる。0件ならエラー、1件ならその卓、複数件なら卓を選ばせる。
```sql
SELECT g.id, g.name
FROM games g
WHERE g.notify_channel_id = ?1 AND g.status = 'active'
  AND (g.gm_user_id = ?2 OR ?3 = 1)                 -- ?3 = 実行者が管理者なら 1
ORDER BY g.name;
```

### ホーム: 自分の「次の予定」
自分が参加している進行中の卓を、**全件**、直近の開催順で。予定がない卓は、最後に「次回:未定」として出す。限定の回は、自分が参加するものだけが対象。
```sql
SELECT g.id, g.name,
  (SELECT MIN(s.start_at) FROM game_sessions s
    WHERE s.game_id = g.id AND s.date >= ?1            -- ?1 = 今日(JST)
      AND (s.audience = 'all'
           OR EXISTS (SELECT 1 FROM session_members sm
                      WHERE sm.session_id = s.id AND sm.user_id = ?2))
  ) AS next_start
FROM games g
JOIN game_members m ON m.game_id = g.id AND m.user_id = ?2
WHERE g.status = 'active'
ORDER BY next_start IS NULL, next_start, g.name;
```

### カレンダー(期間内の確定済みの回)
```sql
SELECT s.id, s.game_id, g.name, s.date, s.day_or_night, s.start_at, s.audience
FROM game_sessions s JOIN games g ON g.id = s.game_id
WHERE s.date BETWEEN ?1 AND ?2 AND g.status = 'active'
ORDER BY s.date, s.start_at;
```

### 予定のロック(自分が参加する回がある枠)
```sql
SELECT s.date, s.day_or_night, g.name
FROM game_sessions s JOIN games g ON g.id = s.game_id
WHERE s.date BETWEEN ?1 AND ?2 AND g.status = 'active'
  AND ((s.audience = 'all' AND EXISTS (
          SELECT 1 FROM game_members m WHERE m.game_id = s.game_id AND m.user_id = ?3))
    OR (s.audience = 'selected' AND EXISTS (
          SELECT 1 FROM session_members sm WHERE sm.session_id = s.id AND sm.user_id = ?3)))
ORDER BY s.date, s.day_or_night;
```
他のメンバーの枠のロール(空き状況の表)は、期間内の全回とその参加者を1回で取得し、アプリ側で突き合わせる。

### 卓の空き状況(メンバーの個人予定)
```sql
SELECT u.id, u.display_name, u.avatar,
       sc.date, sc.day_status, sc.day_note, sc.night_status, sc.night_note
FROM game_members m JOIN users u ON u.id = m.user_id
LEFT JOIN user_schedules sc ON sc.user_id = u.id AND sc.date BETWEEN ?2 AND ?3
WHERE m.game_id = ?1 AND u.left_at IS NULL
ORDER BY u.display_name, sc.date;
```

### 通知Cron(毎時): 送る対象
通知先が未設定、終了した卓、開始を過ぎた回、試行が3回に達した回は、条件の時点で対象外。
```sql
SELECT s.id, s.game_id, s.start_at, s.notify_at
FROM game_sessions s JOIN games g ON g.id = s.game_id
WHERE s.notified_at IS NULL AND s.notify_at IS NOT NULL
  AND s.notify_at <= ?1 AND s.start_at > ?1          -- ?1 = 現在
  AND s.notify_attempts < 3
  AND g.status = 'active' AND g.notify_channel_id IS NOT NULL
ORDER BY s.notify_at
LIMIT 20;                                            -- 1回の実行で処理する上限(外部リクエスト50回・D1クエリ50回の制限のため)
```

### 管理画面: 通知の失敗一覧
試行が3回に達した回、または、開始を過ぎても送れていない回(直近7日)。
```sql
SELECT s.id, g.name, s.start_at, s.notify_attempts, s.notify_error
FROM game_sessions s JOIN games g ON g.id = s.game_id
WHERE s.notified_at IS NULL AND s.notify_at IS NOT NULL
  AND g.status = 'active' AND g.notify_channel_id IS NOT NULL
  AND s.start_at >= ?1 - 7*86400
  AND (s.notify_attempts >= 3 OR (s.start_at <= ?1 AND s.notify_at <= ?1))
ORDER BY s.start_at;
```

### 同期Cron: 削除
```sql
-- 猶予(3日)切れのユーザー(子の行はCASCADEで消える)
DELETE FROM users WHERE left_at IS NOT NULL AND left_at <= ?1 - 3*86400;
-- 個人予定(日付から1か月経過): ?1 = date(今日, '-1 month') のJST日付
DELETE FROM user_schedules WHERE date < ?1;
-- 終了から180日の卓
DELETE FROM games WHERE status = 'ended' AND ended_at <= ?1 - 180*86400;
-- 操作ログ、期限切れのセッション
DELETE FROM audit_logs WHERE created_at <= ?1 - 90*86400;
DELETE FROM auth_sessions WHERE expires_at <= ?1;
```
`DELETE` は、1回の実行で大量の行を消すことがある。D1の無料枠(書き込み10万行/日)に対して、通常は余裕があるが、初回や、大量の削除がある日は、削除件数を操作ログに残す。

---

## 8. 昼夜・日付ルール(JST)

### 昼夜の判定
| 開始時刻(JST) | 昼夜 |
|---|---|
| 0:00〜18:59 | 昼(`'day'`) |
| 19:00〜23:59 | 夜(`'night'`) |

- **日付は、開始時刻のJSTの日付そのまま**。深夜(0:00〜)に始まる回も、その日付の「昼」になる(日をまたぐ特別扱いはしない)。
- 既定の開始時刻は、昼13:00、夜21:00。GMが、自由な時刻に変更できる(昼夜は自動で再計算)。

### 通知時刻(`notify_at`)の計算
1. 基準を、**開始日の「通知時刻」**(JST。既定11:00、1時間単位)とする。
2. 基準が開始時刻**以降**なら、**開始時刻より前になるまで、12時間ずつ遡る**。
3. 計算した結果が、確定した時点ですでに過去なら、`notify_at = NULL`(当日通知なし。確定の通知だけ)。

| 開始(JST) | 通知時刻 | `notify_at`(JST) | 備考 |
|---|---|---|---|
| 12/6 21:00 | 11:00 | 12/6 11:00 | そのまま |
| 12/6 09:00 | 11:00 | 12/5 23:00 | 11:00は開始以降 → 12時間遡る |
| 12/6 01:00 | 11:00 | 12/5 23:00 | 深夜開始。1回遡れば開始より前 |
| 12/6 01:00 | 22:00 | 12/5 22:00 | 22:00 → 10:00 → 前日22:00(2回遡る) |

---

## 9. マイグレーション方針

- ファイルは `migrations/NNNN_説明.sql`(4桁の連番)。**追加のみ**で、適用済みのファイルは編集しない。
- 適用は、**メインのプロジェクトからだけ**行う(ダイスBotのWorkerからは行わない)。順番は、ローカル → 開発用 → 本番。
- **本番に適用する前に、`wrangler d1 export` でバックアップを取る**。
- テーブルの再作成が必要な変更は、マイグレーションの先頭で `PRAGMA defer_foreign_keys = on` を使う。
- 破壊的な変更(列の削除など)は、2段階にする(追加 → 移行 → 削除)。
- 初期データ(`seed`)は、マイグレーションに含めない。ローカルの開発用に、`scripts/seed.ts`(日付が古くならないよう、今日を基準に作る)で用意する。本番に流れないよう、ローカルのDBにしか接続しない。
- `CHECK` の変更は、テーブルの再作成になるので、値が増えそうな列には、最初から `CHECK` を付けない(2.3)。
