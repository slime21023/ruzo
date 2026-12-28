import { existsSync, globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The type check compiles the files in docs/code. These tests make sure that readers see exactly those files.
const root = resolve(import.meta.dirname, '../..')
const read = (file: string): string => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n')
const pages = ['docs/index.md', ...globSync('docs/guide/*.md', { cwd: root })]
const codeBlocks = (markdown: string): string[] => [...markdown.matchAll(/^```(?:ts|typescript|js|javascript)\b.*\n([^]*?)^```$/gm)].map(([, code = '']) => code)

describe.each(pages)('%s', (page) => {
  it('takes its TypeScript from files, which are compiled', () => {
    expect(codeBlocks(read(page))).toEqual([])
  })

  it('includes only files and regions that exist', () => {
    // VitePress shows the whole file when it cannot find the region.
    const includes = read(page).split('\n').filter((line) => line.startsWith('<<<'))
    const broken = includes.filter((line) => {
      const [, file = '', region] = /^<<< @\/([^#\s]+)(?:#(\S+))?$/.exec(line) ?? []
      const path = join('docs', file)
      if (file === '' || !existsSync(join(root, path))) return true
      const regions = [...read(path).matchAll(/^\/\/ #region (\S+)\n[^]+?^\/\/ #endregion \1$/gm)].map(([, name]) => name)
      return region === undefined ? regions.length > 0 : !regions.includes(region)
    })

    expect(broken).toEqual([])
  })
})

it('every example is shown somewhere', () => {
  const shown = pages.map(read).join('\n')
  const examples = globSync('docs/code/**/*.ts', { cwd: root }).map((file) => file.replaceAll('\\', '/'))
  const hidden = examples.filter((file) => read(file).includes('#region') && !shown.includes(`<<< @/${file.slice('docs/'.length)}#`))

  expect(examples.length).toBeGreaterThan(0)
  expect(hidden).toEqual([])
})

it('the README shows the files in docs/code/readme', () => {
  const blocks = codeBlocks(read('README.md'))

  expect(blocks.length).toBeGreaterThan(0)
  for (const block of blocks) {
    const name = /^\/\/ (\S+)\n/.exec(block)?.[1] ?? 'a file name in the first line'
    expect(block).toBe(read(`docs/code/readme/${name}`))
  }
})
