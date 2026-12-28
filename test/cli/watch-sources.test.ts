import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { watchSources } from '../../src/cli/dev/watch-sources.ts'

// A drive that never sends notifications, as in WSL and on some network drives.
vi.mock('node:fs', async (original) => ({
  ...await original<typeof import('node:fs')>(),
  watch: () => ({ on: () => undefined, close: () => undefined }),
}))

function setUp() {
  const root = mkdtempSync(join(tmpdir(), 'ruzo-watch-'))
  writeFileSync(join(root, 'a.ts'), 'one')
  const changes: (readonly string[])[] = []
  const sources = watchSources(root, { onTouch: () => undefined, onSettled: (changed) => changes.push(changed) })
  onTestFinished(() => {
    sources.close()
    rmSync(root, { recursive: true })
  })
  return { root, sources, changes }
}

it('finds changed, new and deleted files without notifications', async () => {
  const { root, sources, changes } = setUp()

  writeFileSync(join(root, 'a.ts'), 'three')
  sources.check()
  await vi.waitUntil(() => changes.length === 1)

  mkdirSync(join(root, 'lib'))
  writeFileSync(join(root, 'lib/b.ts'), '')
  sources.check()
  await vi.waitUntil(() => changes.length === 2)

  rmSync(join(root, 'lib'), { recursive: true })
  sources.check()
  await vi.waitUntil(() => changes.length === 3)

  expect(changes).toEqual([['a.ts'], [join('lib', 'b.ts')], [join('lib', 'b.ts')]])
})

it('finds a new .env, but only in the directory itself', async () => {
  const { root, sources, changes } = setUp()

  mkdirSync(join(root, 'lib'))
  writeFileSync(join(root, 'lib/.env'), 'A=1')
  writeFileSync(join(root, '.env'), 'A=1')
  sources.check()
  await vi.waitUntil(() => changes.length === 1)

  expect(changes).toEqual([['.env']])
})

it('ignores packages, other kinds of files and files that did not change', async () => {
  const { root, sources, changes } = setUp()

  mkdirSync(join(root, 'node_modules'))
  writeFileSync(join(root, 'node_modules/b.ts'), '')
  writeFileSync(join(root, 'notes.txt'), '')
  sources.check()
  await new Promise((resolve) => setTimeout(resolve, 150))

  expect(changes).toEqual([])
})
