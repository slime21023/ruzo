import { describe, expect, it, vi } from 'vitest'
import { Created, GET, Ok, POST, createApp, json } from 'ruzo'
import type { AppOptions, BodyReader, ReplyWriter, Routes } from 'ruzo'
import { openapi } from 'ruzo/openapi'
import { createActions } from 'ruzo/standard-schema'

// Written only against the public interfaces, as a user would.
const stream = (contentType: string): ReplyWriter<ReadableStream<Uint8Array>> => ({
  describe: () => ({ contentType, schema: { type: 'string' } }),
  write: (value) => ({ value }),
})
const file = <const N extends string>(field: N): BodyReader<{ readonly [K in N]: File }> => ({
  describe: () => ({
    contentType: 'multipart/form-data',
    schema: { type: 'object', required: [field], properties: { [field]: { type: 'string', format: 'binary' } } },
  }),
  async read(request) {
    const value = (await request.formData()).get(field)
    if (!(value instanceof File)) return { issues: [{ message: 'Expected a file', path: [field] }] }
    return { value: { [field]: value } as { [K in N]: File } }
  },
})

const { Public } = createActions<{}>()
const encoder = new TextEncoder()
const routes = { a: { report: GET('/report'), upload: POST('/upload') } }

function createServer(release: Promise<void> = Promise.resolve()) {
  return createApp({
    routes,
    controllers: {
      a: {
        report: Public.returns({ 200: stream('text/csv') }).handle(() => Ok(new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(encoder.encode('1\n'))
            await release
            controller.enqueue(encoder.encode('2\n'))
            controller.close()
          },
        }))),
        upload: Public.body(file('photo'), { maxBytes: 5000 }).returns({ 201: json }).handle(({ body }) =>
          Created([body.photo.name, body.photo.size])),
      },
    },
    services: () => ({}),
  })
}

function upload(content: string, field = 'photo'): Request {
  const form = new FormData()
  form.set(field, new File([content], 'p.txt'))
  return new Request('http://test/upload', { method: 'POST', body: form })
}

describe('a custom ReplyWriter', () => {
  it('sends data while the action is still producing it', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const response = await createServer(promise).fetch(new Request('http://test/report'))
    const reader = response.body!.getReader()
    const read = async () => new TextDecoder().decode((await reader.read()).value)

    expect(response.headers.get('content-type')).toBe('text/csv')
    expect(await read()).toBe('1\n')
    resolve()
    expect(await read()).toBe('2\n')
  })
})

/** A server with one action that answers with the given stream. */
function streaming(source: UnderlyingDefaultSource<Uint8Array>, onError = vi.fn<NonNullable<AppOptions<Routes, {}>['onError']>>()) {
  const app = createApp({
    routes: { a: { report: GET('/report') } },
    controllers: { a: { report: Public.returns({ 200: stream('text/csv') }).handle(() => Ok(new ReadableStream(source))) } },
    services: () => ({}),
    onError,
  })
  return { app, onError }
}

describe('a streamed answer', () => {
  it('reports a failure after the start together with its action, and breaks off', async () => {
    const failure = new Error('database gone')
    let pulls = 0
    const { app, onError } = streaming({
      pull(controller) {
        if (pulls++ === 0) controller.enqueue(encoder.encode('1\n'))
        else throw failure
      },
    })
    const response = await app.fetch(new Request('http://test/report'))

    expect(response.status).toBe(200)
    await expect(response.text()).rejects.toThrow('database gone')
    expect(onError).toHaveBeenCalledExactlyOnceWith(failure, expect.objectContaining({ target: expect.objectContaining({ name: 'a.report' }) }))
  })

  it('stops its source without an error when the client leaves', async () => {
    const cancel = vi.fn<() => void>()
    const { app, onError } = streaming({ start: (controller) => controller.enqueue(encoder.encode('1\n')), cancel })
    const reader = (await app.fetch(new Request('http://test/report'))).body!.getReader()
    await reader.read()
    const waiting = reader.read()
    await reader.cancel()
    await waiting

    expect(cancel).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
  })

  it('stops its source for HEAD', async () => {
    const cancel = vi.fn<() => void>()
    const { app } = streaming({ cancel })
    const response = await app.fetch(new Request('http://test/report', { method: 'HEAD' }))

    expect(response.body).toBeNull()
    expect(cancel).toHaveBeenCalledOnce()
  })
})

describe('a body read as a stream by the handler', () => {
  const raw: BodyReader<ReadableStream<Uint8Array>> = {
    describe: () => ({ contentType: 'application/octet-stream', schema: { type: 'string', format: 'binary' } }),
    read: async ({ body }) => body ? { value: body } : { issues: [{ message: 'Expected content' }] },
  }
  const onError = vi.fn<() => void>()
  const app = createApp({
    routes: { a: { save: POST('/save') } },
    controllers: {
      a: {
        save: Public.body(raw, { maxBytes: 10 }).returns({ 201: json }).handle(async ({ body }) => {
          try {
            return Created((await new Response(body).text()).length)
          } catch (error) {
            throw new Error('Could not save', { cause: error }) // As a storage library would.
          }
        }),
      },
    },
    services: () => ({}),
    onError,
  })
  const save = (chunks: readonly string[]) => {
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    })
    const init: RequestInit & { duplex: 'half' } = { method: 'POST', body, duplex: 'half', headers: { 'content-type': 'application/octet-stream' } }
    return app.fetch(new Request('http://test/save', init))
  }

  it('reaches the handler up to the limit', async () => {
    const response = await save(['12345', '67890'])
    expect([response.status, await response.json()]).toEqual([201, 10])
  })

  it('answers 413 when it exceeds the limit while the handler reads it', async () => {
    expect((await save(['12345', '67890', '1'])).status).toBe(413)
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('the limit of a body format', () => {
  const text = (maxBytes?: number): BodyReader<string> => ({
    describe: () => ({ contentType: 'text/plain', schema: { type: 'string' } }),
    read: async (request) => ({ value: await request.text() }),
    ...(maxBytes === undefined ? {} : { maxBytes }),
  })
  const statusOf = async (format: BodyReader<string>, options?: { maxBytes: number }) => {
    const app = createApp({
      routes: { a: { save: POST('/save') } },
      controllers: { a: { save: Public.body(format, options).returns({ 200: json }).handle(({ body }) => Ok(body)) } },
      services: () => ({}),
      maxBodyBytes: 10,
    })
    return (await app.fetch(new Request('http://test/save', { method: 'POST', body: 'x'.repeat(20), headers: { 'content-type': 'text/plain' } }))).status
  }

  it('comes after the limit of the action and before the one of the app', async () => {
    expect(await statusOf(text())).toBe(413)
    expect(await statusOf(text(20))).toBe(200)
    expect(await statusOf(text(20), { maxBytes: 19 })).toBe(413)
    expect(await statusOf(text(19), { maxBytes: 20 })).toBe(200)
  })

  it('must be a number', () => {
    expect(() => Public.body(text(Number.NaN))).toThrow('maxBytes of the body format must be a number of bytes')
  })
})

describe('a custom BodyReader', () => {
  it('gives its value to the handler', async () => {
    expect(await (await createServer().fetch(upload('hello'))).json()).toEqual(['p.txt', 5])
  })

  it('has its issues, content type and size limit handled by the core', async () => {
    const server = createServer()
    const notAForm = new Request('http://test/upload', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })

    expect((await server.fetch(upload('hello', 'other'))).status).toBe(422)
    expect((await server.fetch(notAForm)).status).toBe(415)
    expect((await server.fetch(upload('x'.repeat(6000)))).status).toBe(413)
  })
})

describe('a BodyReader that fails', () => {
  const failure = new Error('disk full')
  const read = vi.fn<() => Promise<never>>(async () => { throw failure })
  const onError = vi.fn<() => void>()
  const failing: BodyReader<string> = { describe: () => ({ contentType: 'text/plain', schema: {} }), read }
  const app = createApp({
    routes: { a: { save: POST('/save') } },
    controllers: { a: { save: Public.body(failing, { maxBytes: 5 }).returns({ 200: json }).handle(({ body }) => Ok(body)) } },
    services: () => ({}),
    onError,
  })
  const save = async (body: string, headers: Record<string, string> = {}) =>
    (await app.fetch(new Request('http://test/save', { method: 'POST', body, headers: { 'content-type': 'text/plain', ...headers } }))).status

  it('is reported as a 500 and not mistaken for a body that is too large', async () => {
    expect(await save('small')).toBe(500)
    expect(onError).toHaveBeenCalledExactlyOnceWith(failure, expect.anything())
  })

  it('is not asked when the client announces too much', async () => {
    read.mockClear()

    expect(await save('123456', { 'content-length': '6' })).toBe(413)
    expect(read).not.toHaveBeenCalled()
  })
})

it('custom formats appear in OpenAPI', async () => {
  const document = await openapi({ app: createServer(), info: { title: 't', version: '1' } })

  expect(document).toMatchObject({
    paths: {
      '/upload': { post: { requestBody: { content: { 'multipart/form-data': {} } } } },
      '/report': { get: { responses: { 200: { content: { 'text/csv': {} } } } } },
    },
  })
})
