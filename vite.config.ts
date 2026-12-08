import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    // Web アプリはビルド前のソースを直接使う（packages/core の dist は Node 向け）
    alias: { '@plotpick/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)) },
  },
})
