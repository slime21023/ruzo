import { once } from 'node:events'
import { connect } from 'node:net'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { serve } from 'ruzo/serve'
import type { Server } from 'ruzo/serve'

// Runs on Node.js and Bun; both servers must behave the same.
let server: Server | undefined
afterEach(() => server?.close())

async function start(handle: (request: Request) => Response | Promise<Response>): Promise<string> {
  server = await serve({ fetch: async (request) => handle(request) }, { port: 0, hostname: '127.0.0.1' })
  return server.url
}

function sendRaw(url: string, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let received = ''
    const socket = connect(Number(new URL(url).port), '127.0.0.1', () => socket.write(text))
    socket.on('data', (chunk) => { received += String(chunk) })
    socket.on('close', () => resolve(received))
    socket.on('error', reject)
  })
}

describe('serve', () => {
  it('passes method, URL, headers and body, and returns the response', async () => {
    const url = await start(async (request) => Response.json(
      { method: request.method, url: request.url, header: request.headers.get('x-a'), body: await request.text() },
      { status: 201, headers: [['x-b', '2'], ['set-cookie', 'a=1'], ['set-cookie', 'b=2']] },
    ))
    const response = await fetch(`${url}/p?q=1`, { method: 'PUT', headers: { 'x-a': '1' }, body: 'text' })

    expect([response.status, response.headers.get('x-b'), response.headers.getSetCookie()]).toEqual([201, '2', ['a=1', 'b=2']])
    expect(await response.json()).toEqual({ method: 'PUT', url: `${url}/p?q=1`, header: '1', body: 'text' })
  })

  it('passes exactly one argument, although Bun offers its server as a second', async () => {
    const handler = vi.fn(async () => new Response())
    server = await serve({ fetch: handler }, { port: 0, hostname: '127.0.0.1' })
    await fetch(server.url)

    expect(handler.mock.calls[0]).toHaveLength(1)
  })

  it('carries bodies of several megabytes in both directions', async () => {
    const url = await start((request) => new Response(request.body))
    const body = '中'.repeat(1_000_000)

    expect(await (await fetch(url, { method: 'POST', body })).text()).toBe(body)
  })

  it('sends a streamed response as it is produced', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const encoder = new TextEncoder()
    const url = await start(() => new Response(new ReadableStream({
      async start(controller) {
        controller.enqueue(encoder.encode('first'))
        await promise
        controller.close()
      },
    })))
    const reader = (await fetch(url)).body?.getReader()

    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe('first')
    resolve()
    expect((await reader?.read())?.done).toBe(true)
  })

  it('tells the app when a client leaves a stream, then still closes', async () => {
    const left = Promise.withResolvers<void>()
    const cancelled = Promise.withResolvers<void>()
    const url = await start((request) => {
      request.signal.addEventListener('abort', () => left.resolve())
      return new Response(new ReadableStream({
        start: (controller) => controller.enqueue(new TextEncoder().encode('first')),
        cancel: () => cancelled.resolve(),
      }))
    })
    const client = new AbortController()
    await (await fetch(url, { signal: client.signal })).body?.getReader().read()
    client.abort()

    await Promise.all([left.promise, cancelled.promise])
    await server?.close()
  })

  it('answers before reading a large body, then still serves and closes', async () => {
    const url = await start((request) => new Response(null, { status: request.method === 'POST' ? 413 : 200 }))

    expect((await fetch(url, { method: 'POST', body: new Uint8Array(5_000_000) })).status).toBe(413)
    expect((await fetch(url)).status).toBe(200)
    await server?.close()
  })

  it('survives clients that are still sending when the answer is complete', async () => {
    // Reading a little and then giving up is what the body limit does to a request that is too large.
    const url = await start(async (request) => {
      const reader = request.body?.getReader()
      await reader?.read()
      await reader?.cancel()
      return new Response(null, { status: 413 })
    })
    const chunk = `10000\r\n${'x'.repeat(0x10000)}\r\n`
    const send = () => sendRaw(url, `POST / HTTP/1.1\r\nHost: h\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n${chunk.repeat(40)}0\r\n\r\n`)

    // The connection may be reset before the client has read the answer; only the server's survival matters.
    await Promise.allSettled([send(), send(), send()])
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect((await fetch(url, { method: 'POST', body: 'x' })).status).toBe(413)
  })

  it('keeps a target that looks like another host as a path', async () => {
    const url = await start((request) => Response.json(new URL(request.url).pathname))
    const answer = await sendRaw(url, 'GET //evil.example/a HTTP/1.1\r\nHost: h\r\nConnection: close\r\n\r\n')

    expect(answer).toContain('"//evil.example/a"')
  })

  it('answers 400 to an invalid host without calling the app', async () => {
    const handler = vi.fn(() => new Response())
    const answer = await sendRaw(await start(handler), 'GET / HTTP/1.1\r\nHost: a b\r\nConnection: close\r\n\r\n')

    expect(answer).toMatch(/^HTTP\/1\.1 400 /)
    expect(handler).not.toHaveBeenCalled()
  })

  it('reports a failure of the app and answers 500 without details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => log.mockRestore())
    const failure = new Error('private detail')
    const response = await fetch(await start(() => { throw failure }))

    expect([response.status, await response.text()]).toEqual([500, ''])
    expect(log).toHaveBeenCalledExactlyOnceWith(failure)
  })

  it('aborts the request signal when the client leaves', async () => {
    const { promise: aborted, resolve } = Promise.withResolvers<void>()
    const { promise: started, resolve: markStarted } = Promise.withResolvers<void>()
    const url = await start(async (request) => {
      request.signal.addEventListener('abort', () => resolve())
      markStarted()
      await aborted
      return new Response()
    })
    const client = new AbortController()
    const pending = fetch(url, { signal: client.signal }).catch(() => 'left')
    await started
    client.abort()

    expect(await pending).toBe('left')
    await aborted
  })

  it('finishes running requests before close() resolves, and accepts no new ones', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const { promise: started, resolve: markStarted } = Promise.withResolvers<void>()
    const url = await start(async () => {
      markStarted()
      await promise
      return new Response('done')
    })
    const running = fetch(url).then((response) => response.text())
    await started
    const closed = server?.close()
    resolve()

    expect(await running).toBe('done')
    await closed
    await expect(fetch(url)).rejects.toThrow()
  })

  it('does not let unused connections hold up close()', async () => {
    const url = await start(() => new Response())
    const socket = connect(Number(new URL(url).port), '127.0.0.1')
    await once(socket, 'connect')
    await fetch(url)

    await server?.close()
    socket.destroy()
  }, 2000)

  it('waits for ready() and does not start when it fails', async () => {
    const order: string[] = []
    const fetchable = { fetch: async () => new Response(), ready: async () => { order.push('ready') } }
    server = await serve(fetchable, { port: 0, hostname: '127.0.0.1' })
    order.push('started')

    expect(order).toEqual(['ready', 'started'])
    await expect(serve({ ...fetchable, ready: async () => { throw new Error('no database') } }, { port: 0 })).rejects.toThrow('no database')
  })

  it('rejects when the port is taken', async () => {
    const url = await start(() => new Response())

    await expect(serve({ fetch: async () => new Response() }, { port: Number(new URL(url).port), hostname: '127.0.0.1' })).rejects.toThrow()
  })
})
