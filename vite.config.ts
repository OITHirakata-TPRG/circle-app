import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
  // IPv4のループバックで待ち受ける(自分のPCからしか、つながらない)。
  // 既定の `localhost` は、IPv6(::1)だけになることがあり、Dev Containerのポート転送がつながらない。
  server: { host: '127.0.0.1' },
})
