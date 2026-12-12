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
