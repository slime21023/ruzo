import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Location, Problem } from './problem.ts'

const LINES_AROUND = 2

const STYLE = `
:root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif }
body { max-width: 60rem; margin: 3rem auto; padding: 0 1rem }
article { margin-block: 2.5rem }
h2 { font-size: 1.1rem; margin: 0 }
pre { overflow: auto; padding: 1rem; border-radius: 6px; font-size: .85rem; background: color-mix(in srgb, CanvasText 7%, Canvas) }
pre.reason { white-space: pre-wrap; overflow-wrap: anywhere }
.place { font-family: ui-monospace, monospace }
mark { background: color-mix(in srgb, crimson 25%, Canvas); color: inherit }
`

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)

function renderSource({ file, line }: Location, root: string): string {
  let lines: readonly string[]
  try {
    lines = readFileSync(resolve(root, file), 'utf8').split(/\r?\n/)
  } catch {
    return '' // Deleted since the check. The message still names it.
  }
  const first = Math.max(1, line - LINES_AROUND)
  const shown = lines.slice(first - 1, line + LINES_AROUND).map((text, i) => {
    const row = `${String(first + i).padStart(5)}  ${escapeHtml(text)}`
    return first + i === line ? `<mark>${row}</mark>` : row
  })
  return `<pre>${shown.join('\n')}</pre>`
}

function renderProblem({ title, summary, details, location }: Problem, root: string): string {
  const place = location ? `<p class="place">${escapeHtml(formatLocation(location))}</p>${renderSource(location, root)}` : ''
  const more = details === undefined ? '' : `<details><summary>Full message</summary><pre>${escapeHtml(details)}</pre></details>`
  return `<article><h2>${escapeHtml(title)}</h2>${place}<pre class="reason">${escapeHtml(summary)}</pre>${more}</article>`
}

export const formatLocation = ({ file, line, column }: Location): string => `${file}:${line}:${column}`

/** A page without its end, so that RELOAD can follow in the same response. The app's URLs all stay its own that way. */
export function renderPage(heading: string, problems: readonly Problem[], root: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeHtml(heading)}</title><style>${STYLE}</style>
<h1>${escapeHtml(heading)}</h1>${problems.map((problem) => renderProblem(problem, root)).join('')}
<p>This page reloads by itself after the next change.</p>
`
}

export const RELOAD = '<script>location.reload()</script>'
