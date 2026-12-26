import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { publicPages } from './publicPages'
export default defineConfig({
  appType: 'mpa',
  plugins: [publicPages()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: {
      allow: ['./', '../shared', '../node_modules'].map((path) =>
        fileURLToPath(new URL(path, import.meta.url)),
      ),
    },
    proxy: { '/api': { target: 'http://127.0.0.1:' + (process.env.PORT || 8080), ws: true } },
  },
})
