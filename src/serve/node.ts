import { createServer } from 'node:http'
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import type { Fetchable, ServeOptions, Server } from './types.ts'

export type { Fetchable, ServeOptions, Server } from './types.ts'

/** How long a client that is still sending gets to read an early answer such as 413. */
const EARLY_ANSWER_GRACE_MS = 500

function toRequest(message: IncomingMessage, signal: AbortSignal): Request {
  const headers = new Headers()
  for (let i = 0; i < message.rawHeaders.length; i += 2) {
    headers.append(message.rawHeaders[i] ?? '', message.rawHeaders[i + 1] ?? '')
  }
  const target = message.url ?? '/'
  if (!target.startsWith('/')) throw new TypeError(`Unsupported request target ${target}`)
  // Concatenated rather than resolved: a target such as //example.com/ must stay a path.
  const url = `http://${message.headers.host ?? 'localhost'}${target}`

  const method = message.method ?? 'GET'
  if (method === 'GET' || method === 'HEAD') return new Request(url, { method, headers, signal })
  // Node's stream type and the DOM's describe the same object but do not match structurally.
  const body = Readable.toWeb(message) as unknown as ReadableStream<Uint8Array<ArrayBuffer>>
  const init: RequestInit & { duplex: 'half' } = { method, headers, signal, body, duplex: 'half' }
  return new Request(url, init)
}

function toNodeHeaders(headers: Headers): OutgoingHttpHeaders {
  const cookies = headers.getSetCookie()
  return { ...Object.fromEntries(headers), ...(cookies.length > 0 ? { 'set-cookie': cookies } : {}) }
}

async function sendResponse(response: Response, message: IncomingMessage, out: ServerResponse): Promise<void> {
  const headers = toNodeHeaders(response.headers)
  // Answered before the whole body arrived, so the rest of this connection cannot be read as a new request.
  if (!message.complete) headers.connection = 'close'
  out.writeHead(response.status, headers)
  if (response.body && message.method !== 'HEAD') {
    await pipeline(Readable.fromWeb(response.body as unknown as NodeReadableStream), out)
  } else {
    out.end()
  }
}

/** Frees the connection from a body that the app did not read to the end. */
function releaseBody(message: IncomingMessage, socket: Socket): void {
  if (message.complete) {
    message.resume()
    return
  }
  setTimeout(() => socket.destroy(), EARLY_ANSWER_GRACE_MS)
}

async function handle(app: Fetchable, message: IncomingMessage, out: ServerResponse): Promise<void> {
  const { socket } = message // Kept, because Node.js clears it once the message is destroyed.
  const disconnect = new AbortController()
  out.on('close', () => { if (!out.writableFinished) disconnect.abort() })
  out.on('finish', () => releaseBody(message, socket))

  let request: Request
  try {
    request = toRequest(message, disconnect.signal)
  } catch {
    out.writeHead(400, { connection: 'close' }).end()
    return
  }
  try {
    await sendResponse(await app.fetch(request), message, out)
  } catch (error) {
    if (disconnect.signal.aborted) return // The client left; there is nobody to answer.
    console.error(error)
    if (out.headersSent) out.destroy()
    else out.writeHead(500).end()
  }
}

export async function serve(app: Fetchable, { port = 3000, hostname }: ServeOptions = {}): Promise<Server> {
  await app.ready?.()

  // Node's closeIdleConnections() overlooks connections that never carried a request, such as those that
  // browsers open in advance. They would keep close() waiting, so idle sockets are tracked here.
  const idle = new Set<Socket>()
  let closing: Promise<void> | undefined

  const server = createServer((message, out) => {
    const { socket } = message
    idle.delete(socket)
    out.on('close', () => {
      if (closing) socket.destroy()
      else if (!socket.destroyed) idle.add(socket)
    })
    void handle(app, message, out)
  })
  server.on('connection', (socket) => {
    idle.add(socket)
    socket.on('close', () => idle.delete(socket))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, hostname, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  const host = hostname === undefined || hostname === '0.0.0.0' || hostname === '::' ? 'localhost' : hostname
  return {
    url: `http://${host.includes(':') ? `[${host}]` : host}:${actualPort}`,
    close: () => closing ??= new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
      for (const socket of idle) socket.destroy()
    }),
  }
}
