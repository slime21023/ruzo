import { describe, expect, it } from 'vitest'
import { Created, GET, Ok, POST, createApp, json } from 'ruzo'
import type { BodyReader, ReplyWriter } from 'ruzo'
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

it('custom formats appear in OpenAPI', async () => {
  const document = await openapi({ app: createServer(), info: { title: 't', version: '1' } })

  expect(document).toMatchObject({
    paths: {
      '/upload': { post: { requestBody: { content: { 'multipart/form-data': {} } } } },
      '/report': { get: { responses: { 200: { content: { 'text/csv': {} } } } } },
    },
  })
})
