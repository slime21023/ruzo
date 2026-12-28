import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createServer, request as forward } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { checkTypes, excerpt, findCompiler } from './check-types.ts'
import type { Message, Problem } from './types.ts'
import { watchSources } from './watch.ts'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { port: { type: 'string', default: process.env.PORT ?? '3000' }, project: { type: 'string', default: 'tsconfig.json' }, 'no-typecheck': { type: 'boolean', default: false } } })
const root = process.cwd()
const entry = resolve(positionals[0] ?? 'app.ts')
const compiler = values['no-typecheck'] ? undefined : findCompiler(root)
const PATIENCE_MS = 10_000

type State = { kind: 'running'; url: string } | { kind: 'broken'; problems: Problem[] }
let state: State | undefined // undefined while a run is being prepared
let settled = Promise.withResolvers<void>()
let version = 0
let before: State | undefined // the state to return to when a save changed nothing
let child: ChildProcess | undefined
let abort = new AbortController()
const pages = new Set<ServerResponse>()

async function stop(old: ChildProcess | undefined): Promise<void> {
  if (!old || old.exitCode !== null || old.signalCode !== null) return
  const gone = once(old, 'exit')
  old.kill()
  const force = setTimeout(() => old.kill('SIGKILL'), 2000)
  await gone
  clearTimeout(force)
}

let failure: Problem | undefined // Why the current child stopped, if it did.

function start(mine: number): Promise<Message> {
  failure = undefined
  const runner = fileURLToPath(new URL('./runner.ts', import.meta.url))
  const started = child = spawn(process.execPath, [runner, entry], { cwd: root, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
  return new Promise((done) => {
    let last: Message | undefined
    let heard = false // that it listens
    started.on('message', (message) => {
      last = message as Message
      heard ||= last.kind === 'listening'
      done(last)
    })
    started.on('exit', (code, signal) => {
      const failed: Message = last?.kind === 'failed' ? last : { kind: 'failed', text: `The app stopped (${signal ?? `exit code ${code}`}). See the terminal.` }
      done(failed)
      if (mine !== version) return
      failure = { title: heard ? 'The app stopped' : 'The app did not start', text: failed.text }
      if (state?.kind === 'running') become({ kind: 'broken', problems: [failure] })
    })
  })
}

function become(next: State): void {
  before = undefined
  state = next
  if (next.kind === 'broken') {
    for (const p of next.problems) console.error(`\n✗ ${p.file ? `${p.file}:${p.line}:${p.column} ` : ''}${p.title}\n${p.text}`)
  }
  settled.resolve()
  for (const page of pages) page.end('<script>location.reload()</script>')
  pages.clear()
}

async function run(): Promise<void> {
  const mine = ++version
  const began = performance.now()
  abort.abort(); abort = new AbortController()
  const types = compiler ? checkTypes(root, compiler, values.project, abort.signal).catch((): Problem[] => []) : Promise.resolve([])
  const old = child
  await stop(old)
  if (mine !== version) return
  const [message, problems] = await Promise.all([start(mine), types])
  if (mine !== version) return
  // It may also have crashed after listening, while the types were still being checked.
  const all: Problem[] = [...(failure ? [failure] : message.kind === 'failed' ? [{ title: 'The app did not start', text: message.text }] : []), ...problems]
  if (all.length || message.kind === 'failed') return become({ kind: 'broken', problems: all })
  become({ kind: 'running', url: message.url })
  console.log(`✓ ready in ${Math.round(performance.now() - began)} ms`)
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const isLocal = (host = '') => /^(localhost|[\w-]+\.localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)

/** The deepest line of a type error says what is wrong; the lines above only say where it was noticed. */
const reason = ({ title, text }: Problem): string => {
  const lines = text.split('\n')
  if (!title.startsWith('TS') || lines.length < 2) return `<pre>${escape(text)}</pre>`
  const path = [...text.matchAll(/Types of property '(.+?)' are incompatible/g)].map((found) => found[1]).join(' › ')
  return `<pre>${path && `${escape(path)}: `}${escape(lines.at(-1)!.trim())}</pre><details><summary>Full message</summary><pre>${escape(text)}</pre></details>`
}

function explain(message: IncomingMessage, out: ServerResponse, problems: Problem[]): void {
  if (!isLocal(message.headers.host)) { out.writeHead(500).end(); return } // Source code is only for this machine.
  if (!message.headers.accept?.includes('text/html')) {
    out.writeHead(500, { 'content-type': 'application/problem+json' })
    out.end(JSON.stringify({ status: 500, title: 'ruzo dev cannot run the app', errors: problems.map(({ title, text, file, line }) => ({ message: `${title}: ${text}`, ...(file ? { file, line } : {}) })) }))
    return
  }
  out.writeHead(500, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  // Left open on purpose: the script that reloads the page is sent when the state changes.
  out.write(`<!doctype html><meta charset=utf-8><title>ruzo dev</title><style>:root{color-scheme:light dark;font:16px/1.5 system-ui}body{max-width:60rem;margin:3rem auto;padding:0 1rem}pre{overflow:auto;padding:1rem;background:color-mix(in srgb,CanvasText 7%,Canvas);border-radius:6px;font-size:.85rem}article{margin:0 0 2.5rem}h2{font-size:1rem;margin:0}.at{font-family:monospace}</style>
<h1>${problems.length ? 'The app cannot run' : 'Still starting…'}</h1>${problems.map((p) => `<article><h2>${escape(p.title)}</h2>${p.file ? `<p class=at>${escape(p.file)}:${p.line}:${p.column}</p><pre>${escape(excerpt(root, p))}</pre>` : ''}${reason(p)}</article>`).join('')}<p>This page reloads when a file changes.</p>\n`)
  pages.add(out)
  out.on('close', () => pages.delete(out))
}

async function whenSettled(out: ServerResponse): Promise<State | undefined> {
  const deadline = Date.now() + PATIENCE_MS
  while (!state && Date.now() < deadline && !out.destroyed) {
    await Promise.race([settled.promise, new Promise((done) => setTimeout(done, deadline - Date.now()).unref())])
  }
  return state
}

async function answer(message: IncomingMessage, out: ServerResponse, isRetry = false): Promise<void> {
  if (!isRetry && state) sources.check()
  const now = await whenSettled(out)
  if (now?.kind !== 'running') return explain(message, out, now?.problems ?? [])
  const upstream = forward(now.url + '/', { method: message.method, path: message.url, headers: message.rawHeaders as never, agent: false, setHost: false }, (reply) => {
    out.writeHead(reply.statusCode ?? 502, reply.rawHeaders)
    reply.pipe(out)
    reply.on('error', () => out.destroy())
  })
  upstream.on('error', () => {
    if (out.destroyed) return
    if (out.headersSent) out.destroy()
    // A reload cut it off before an answer began. Reading twice is safe; anything else must not run twice.
    else if (!isRetry && state !== now && ['GET', 'HEAD'].includes(message.method!)) void answer(message, out, true)
    else out.writeHead(502).end('ruzo dev: the app stopped while it was answering\n')
  })
  out.on('close', () => upstream.destroy())
  message.pipe(upstream)
}

const server = createServer((message, out) => { void answer(message, out) })
server.once('error', (error) => { console.error(error.message); process.exit(2) })
server.listen(Number(values.port), 'localhost', () => {
  const address = server.address()
  console.log(`ruzo dev on http://localhost:${typeof address === 'object' ? address?.port : values.port} (${process.versions.bun ? `Bun ${process.versions.bun}` : `Node.js ${process.version}`})`)
})
// Requests wait from the first sign of a change, so none is answered by the old code.
const sources = watchSources(root, {
  touched() { if (state) { before = state; state = undefined; settled = Promise.withResolvers() } },
  settled(files) {
    if (files.length) { before = undefined; console.log(`↻ ${files.join(', ')}`); void run() }
    else if (before && !state) { state = before; before = undefined; settled.resolve() } // Saved without a change.
  },
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { version++; void stop(child).then(() => process.exit(0)) })
await run()
