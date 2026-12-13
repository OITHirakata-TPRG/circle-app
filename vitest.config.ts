import path from 'node:path'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

// Viteの設定(vite.config.ts)とは分ける(テストでは、画面のビルド用プラグインを使わない)
export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'))
      return {
        wrangler: { configPath: './wrangler.jsonc' },
        // テスト専用のバインディング: セットアップファイルで、マイグレーションを適用する
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
  },
})
