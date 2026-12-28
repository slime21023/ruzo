import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const source = (path: string): string => fileURLToPath(new URL(`./src/${path}`, import.meta.url))
const serveEntry = process.versions.bun ? 'serve/bun.ts' : 'serve/node.ts'

// Tests import the package by name but run its source. test/package covers the built files.
const resolve = {
  alias: [
    { find: /^ruzo$/, replacement: source('index.ts') },
    { find: /^ruzo\/typebox$/, replacement: source('schema/typebox.ts') },
    { find: /^ruzo\/standard-schema$/, replacement: source('schema/standard-schema.ts') },
    { find: /^ruzo\/openapi$/, replacement: source('openapi/index.ts') },
    { find: /^ruzo\/filters$/, replacement: source('filters/index.ts') },
    { find: /^ruzo\/formats$/, replacement: source('formats/index.ts') },
    { find: /^ruzo\/web$/, replacement: source('web/index.ts') },
    { find: /^ruzo\/static$/, replacement: source('static/index.ts') },
    { find: /^ruzo\/serve$/, replacement: source(serveEntry) },
  ],
}

export default defineConfig({
  test: {
    projects: [
      {
        resolve,
        test: { name: 'runtime', include: ['test/{core,schema,openapi,filters,formats,web,static,serve,cli,docs}/**/*.test.ts'] },
      },
      {
        test: {
          name: 'types',
          include: [],
          typecheck: { enabled: true, only: true, include: ['test/types/**/*.test-d.ts'], tsconfig: './tsconfig.json' },
        },
      },
      {
        test: { name: 'package', include: ['test/package/**/*.test.ts'], testTimeout: 60_000 },
      },
    ],
  },
})
