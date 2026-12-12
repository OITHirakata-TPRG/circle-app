-- 開発用の初期データ(ローカル専用)。`pnpm db:seed:local` で入れる。何度実行しても、同じ結果になる。
-- src/worker/dev/fixtures.ts のモックのメンバーと、Discord ID を合わせてある(同期しても、変更が出ない)。
-- 階級・期のロールの対応は、fixtures.ts を参照(階級4〜1、24期・25期)。

INSERT INTO users (id, discord_id, display_name, avatar, rank_level, term, is_admin, left_at, created_at) VALUES
  ('dev-user-admin',  '800000000000000001', '管理者さん', NULL, NULL, NULL, 1, NULL, 1780000000),
  ('dev-user-gm',     '800000000000000002', 'GM太郎',     NULL, 3,    24,   0, NULL, 1780000000),
  ('dev-user-member', '800000000000000003', '一般さん',   NULL, 2,    24,   0, NULL, 1780000000),
  ('dev-user-junior', '800000000000000004', '下位さん',   NULL, 1,    25,   0, NULL, 1780000000)
ON CONFLICT(discord_id) DO UPDATE SET
  display_name = excluded.display_name, avatar = excluded.avatar, rank_level = excluded.rank_level,
  term = excluded.term, is_admin = excluded.is_admin, left_at = NULL;

INSERT INTO auth_identities (id, user_id, provider, provider_key, secret_hash, created_at)
SELECT 'dev-identity-' || substr(id, 10), id, 'discord', discord_id, NULL, 1780000000
FROM users WHERE id LIKE 'dev-user-%'
ON CONFLICT(provider, provider_key) DO NOTHING;
