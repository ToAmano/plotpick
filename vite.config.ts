import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const core = (file: string) => fileURLToPath(new URL(`./packages/core/src/${file}`, import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    // Web アプリ（とテスト）はビルド前のソースを直接使う（packages/core の dist は Node 向け）
    alias: [
      { find: /^@plotpick\/core$/, replacement: core('index.ts') },
      { find: /^@plotpick\/core\/node$/, replacement: core('node.ts') },
    ],
  },
})
