import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { target: 'chrome140', chunkSizeWarningLimit: 1200 },
  server: {
    host: '127.0.0.1',
    watch: { ignored: ['**/.test-data/**', '**/release/**'] },
  },
})
