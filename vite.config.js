import { defineConfig } from 'vite'

export default defineConfig(async ({ command }) => ({
  root: 'web',
  server: { fs: { allow: ['web', 'shared', 'node_modules'] } },
  build: { outDir: '../dist', emptyOutDir: true, license: { fileName: 'THIRD-PARTY-LICENSES.md' } },
  plugins: command === 'serve' ? [(await import('./server/local.js')).localApi()] : []
}))
