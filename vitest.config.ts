import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const resolve = {
  alias: [
    { find: /^ruzo$/, replacement: fileURLToPath(new URL('./src/index.ts', import.meta.url)) },
    { find: /^ruzo\/filters$/, replacement: fileURLToPath(new URL('./src/filters/index.ts', import.meta.url)) },
    { find: /^ruzo\/contract$/, replacement: fileURLToPath(new URL('./src/contract/index.ts', import.meta.url)) },
  ],
}

export default defineConfig({
  test: {
    projects: [
      {
        resolve,
        test: {
          name: 'portable',
          include: ['test/portable/**/*.test.ts'],
        },
      },
      {
        resolve,
        test: {
          name: 'node',
          include: ['test/node/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'types',
          include: [],
          typecheck: {
            enabled: true,
            only: true,
            include: ['test/types/**/*.test-d.ts'],
            tsconfig: './tsconfig.json',
          },
        },
      },
    ],
  },
})
