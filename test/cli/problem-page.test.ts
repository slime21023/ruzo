import { expect, it } from 'vitest'
import { renderPage } from '../../src/cli/dev/problem-page.ts'

const root = import.meta.dirname

it('escapes messages, which may quote what a user sent', () => {
  expect(renderPage('Broken', [{ title: '<b>', summary: '<script>alert(1)</script>', details: '"&' }], root)).not.toMatch(/<b>|<script>|"&"/)
})

it('marks the line of the problem in its source', () => {
  const page = renderPage('Broken', [{ title: 'TS1', summary: 'wrong', location: { file: 'problem-page.test.ts', line: 1, column: 1 } }], root)
  expect(page).toContain('problem-page.test.ts:1:1')
  expect(page).toMatch(/<mark> +1 {2}import \{ expect, it \}/)
})

it('still names a file that is gone', () => {
  const page = renderPage('Broken', [{ title: 'TS1', summary: 'wrong', location: { file: 'gone.ts', line: 7, column: 1 } }], root)
  expect(page).toContain('gone.ts:7:1')
})
