import { createServer, request as sendRequest } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Problem } from './problem.ts'
import { RELOAD, renderPage } from './problem-page.ts'
import type { State, Supervisor } from './supervisor.ts'

/** After this long, a page says that the app is still starting. */
const PATIENCE_MS = 10_000
/** While a response is open, how often to look for changes that the system did not report. */
const CHECK_MS = 500
const LOCAL_HOST = /^(?:(?:[\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i

const isSafe = (method: string | undefined): boolean => method === 'GET' || method === 'HEAD'

/** Passes requests to the app, and answers itself only while the app cannot run. */
export function createDevServer(supervisor: Supervisor, root: string): Server {
  const explain = async (message: IncomingMessage, out: ServerResponse, problems: readonly Problem[] | undefined): Promise<void> => {
    const status = problems ? 500 : 503
    // The page shows source code. Another site could point its own name at this machine to read it.
    if (!LOCAL_HOST.test(message.headers.host ?? '')) {
      out.writeHead(status).end()
      return
    }
    const heading = problems ? 'The app cannot run' : 'The app is still starting'
    if (!message.headers.accept?.includes('text/html')) {
      const errors = problems?.map(({ title, summary, location }) => ({ message: `${title}: ${summary}`, ...location }))
      out.writeHead(status, { 'content-type': 'application/problem+json', 'cache-control': 'no-store' })
      out.end(JSON.stringify({ status, title: heading, ...(errors ? { errors } : {}) }))
      return
    }
    const changed = supervisor.changed()
    out.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    out.write(renderPage(heading, problems ?? [], root))
    await changed
    out.end(RELOAD)
  }

  const forward = (message: IncomingMessage, out: ServerResponse, { url }: State & { kind: 'running' }, isRetry: boolean): void => {
    const { hostname, port } = new URL(url)
    const upstream = sendRequest({
      hostname, port, method: message.method, path: message.url, headers: message.rawHeaders, setHost: false, agent: false,
    }, (answer) => {
      out.writeHead(answer.statusCode ?? 502, answer.rawHeaders)
      answer.on('error', () => out.destroy()) // Cut off, as the app would have done.
      answer.pipe(out)
    })
    upstream.on('error', () => {
      if (out.destroyed) return // The client left first.
      if (out.headersSent) out.destroy()
      // Cut off by a reload before it was answered. Only a request that changes nothing may run a second time.
      else if (isSafe(message.method) && !isRetry) void answer(message, out, true)
      else out.writeHead(502, { 'content-type': 'text/plain' }).end('ruzo dev: the app stopped before it answered this request\n')
    })
    out.on('close', () => upstream.destroy())
    message.pipe(upstream)
  }

  const answer = async (message: IncomingMessage, out: ServerResponse, isRetry = false): Promise<void> => {
    const state = await supervisor.current(PATIENCE_MS)
    if (out.destroyed) return
    if (state?.kind === 'running') forward(message, out, state, isRetry)
    else await explain(message, out, state?.problems)
  }

  // An open error page or a slow action ends with a reload, and no new request may come that would notice the change.
  let openResponses = 0
  let checks: NodeJS.Timeout | undefined
  return createServer((message, out) => {
    openResponses += 1
    checks ??= setInterval(supervisor.check, CHECK_MS)
    out.on('close', () => {
      openResponses -= 1
      if (openResponses > 0) return
      clearInterval(checks)
      checks = undefined
    })
    void answer(message, out)
  })
}
