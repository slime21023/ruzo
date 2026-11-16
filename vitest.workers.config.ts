import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: {
    alias: [
      { find: /^ruzo$/, replacement: fileURLToPath(new URL('./src/index.ts', import.meta.url)) },
      { find: /^ruzo\/filters$/, replacement: fileURLToPath(new URL('./src/filters/index.ts', import.meta.url)) },
      { find: /^ruzo\/contract$/, replacement: fileURLToPath(new URL('./src/contract/index.ts', import.meta.url)) },
    ],
  },
  plugins: [
    cloudflareTest({
      miniflare: { compatibilityDate: '2026-10-01' },
    }),
  ],
  test: {
    name: 'workerd',
    include: ['test/portable/**/*.test.ts'],
  },
})
