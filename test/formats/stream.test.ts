import Type from 'typebox'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Created, GET, Ok, POST, createApp, json } from 'ruzo'
import type { Action } from 'ruzo'
import { stream } from 'ruzo/formats'
import { openapi } from 'ruzo/openapi'
import { createActions, events } from 'ruzo/typebox'

const { Public } = createActions<{}>()
afterEach(() => { vi.useRealTimers() })

function create(run: Action<{}, {}>, route: ReturnType<typeof GET<'/'>> = GET('/')) {
  const onError = vi.fn<(error: unknown) => void>()
  const app = createApp({ routes: { a: { run: route } }, controllers: { a: { run } }, services: () => ({}), onError })
  return { app, onError, get: () => app.fetch(new Request('http://test/')) }
}

/** What a careless handler could return in place of a source, or yield in place of a chunk. */
const UNEXPECTED: readonly [string, unknown][] = [
  ['undefined', undefined], ['null', null], ['false', false], ['a number', 1], ['an object', {}], ['an array', ['a']],
  ['a Promise', Promise.resolve('a')], ['a Response', new Response('a')],
]

describe('stream as an answer', () => {
  it('sends text and bytes from a generator', async () => {
    async function* rows() {
      yield 'a,ü\n'
      yield new TextEncoder().encode('1,2\n')
    }
    const response = await create(Public.returns({ 200: stream('text/csv') }).handle(() => Ok(rows()))).get()

    expect([response.headers.get('content-type'), await response.text()]).toEqual(['text/csv', 'a,ü\n1,2\n'])
  })

  it('sends a web stream', async () => {
    const response = await create(Public.returns({ 200: stream('text/plain') }).handle(() => Ok(new Blob(['abc']).stream()))).get()
    expect(await response.text()).toBe('abc')
  })

  it('takes the next chunk only when the client wants it, and ends the generator when the client leaves', async () => {
    const steps: string[] = []
    async function* rows() {
      try {
        for (let row = 0; ; row++) {
          steps.push(`row ${row}`)
          yield `${row}\n`
        }
      } finally {
        steps.push('closed')
      }
    }
    const { get, onError } = create(Public.returns({ 200: stream('text/csv') }).handle(() => Ok(rows())))
    const reader = (await get()).body!.getReader()
    await reader.read()
    await reader.read()
    await reader.cancel()

    expect(steps).toEqual(['row 0', 'row 1', 'closed'])
    expect(onError).not.toHaveBeenCalled()
  })

  it.each(UNEXPECTED)('refuses %s as a source with a 500', async (_name, value) => {
    const { get, onError } = create(Public.returns({ 200: stream('text/csv') }).handle(() => Ok(value) as never))

    expect((await get()).status).toBe(500)
    expect(String(onError.mock.calls[0]?.[0])).toContain('Expected a stream or an async generator')
  })

  it.each(UNEXPECTED)('refuses %s as a chunk, and ends the generator', async (_name, value) => {
    // yield awaits a Promise, so the chunk is then its text.
    if (value instanceof Promise) return
    const closed = vi.fn<() => void>()
    async function* rows() {
      try { yield value } finally { closed() }
    }
    const { get, onError } = create(Public.returns({ 200: stream('text/csv') }).handle(() => Ok(rows()) as never))

    await expect((await get()).text()).rejects.toThrow('A stream can send text and bytes')
    expect(onError).toHaveBeenCalledOnce()
    expect(closed).toHaveBeenCalledOnce()
  })

  it('needs one valid content type', () => {
    expect(() => stream('csv')).toThrow('expects a content type')
    expect(() => stream('')).toThrow('expects a content type')
    expect(() => Public.returns({ 200: stream('image/*') })).toThrow('one content type')
  })
})

describe('stream as a body', () => {
  const save = Public.body(stream('image/*'), { maxBytes: 5 }).returns({ 201: json })
    .handle(async ({ body }) => Created(await new Response(body).text()))
  const { app } = create(save, POST('/') as never)
  const send = async (type: string, body: string | null) => {
    const response = await app.fetch(new Request('http://test/', { method: 'POST', body, headers: { 'content-type': type } }))
    return [response.status, await response.json()]
  }

  it('reaches the handler, also when empty', async () => {
    expect(await send('image/png', 'abc')).toEqual([201, 'abc'])
    expect(await send('image/png', null)).toEqual([201, ''])
  })

  it.each([
    ['image/*', 'IMAGE/PNG; a=b', 201], ['image/*', 'imagex/png', 415], ['image/*', 'image', 415], ['image/*', undefined, 415],
    ['*/*', 'text/plain', 201], ['*/*', undefined, 201],
  ])('declared as %s answers %s with %i', async (declared, sent, status) => {
    const { app: server } = create(Public.body(stream(declared)).returns({ 201: json }).handle(() => Created(1)), POST('/') as never)
    const headers: Record<string, string> = sent === undefined ? {} : { 'content-type': sent }
    const response = await server.fetch(new Request('http://test/', { method: 'POST', body: new Uint8Array([1]), headers }))

    expect(response.status).toBe(status)
  })

  it('has its content type and size checked', async () => {
    expect(await send('text/plain', 'abc')).toEqual([415, expect.anything()])
    expect(await send('image/png', 'abcdef')).toEqual([413, expect.anything()])
  })
})

describe('events', () => {
  const Instant = Type.Codec(Type.String()).Decode((text) => new Date(text)).Encode((date) => date.toISOString())
  const Tick = Type.Object({ n: Type.Integer(), at: Type.Optional(Instant) })
  const answerWith = (source: () => unknown) => create(Public.returns({ 200: events(Tick) }).handle(() => Ok(source()) as never))

  it('formats events, applies codecs and removes undeclared fields', async () => {
    const response = await answerWith(async function* () {
      yield { data: { n: 1, secret: 'x' } }
      yield { data: { n: 2, at: new Date(0) }, event: 'tick', id: '2' }
    }).get()

    expect(response.headers.get('content-type')).toBe('text/event-stream')
    expect(await response.text()).toBe('data: {"n":1}\n\nevent: tick\nid: 2\ndata: {"n":2,"at":"1970-01-01T00:00:00.000Z"}\n\n')
  })

  it.each<[string, unknown, string]>([
    ['data that does not fit', { data: { n: 'x' } }, '/n: must be integer'],
    ['a value without data', { n: 1 }, 'must be an object with "data"'],
    ['undefined', undefined, 'must be an object with "data"'],
    ['a line break in the id', { data: { n: 1 }, id: '1\ndata: forged' }, 'id of an event must be text without line breaks'],
    ['a number as the name', { data: { n: 1 }, event: 1 }, 'event of an event must be text'],
  ])('breaks off instead of sending %s', async (_name, item, message) => {
    const { get, onError } = answerWith(async function* () { yield item })

    await expect((await get()).text()).rejects.toThrow(message)
    expect(onError).toHaveBeenCalledOnce()
  })

  it.each(UNEXPECTED)('refuses %s as a source with a 500', async (_name, value) => {
    expect((await answerWith(() => value).get()).status).toBe(500)
  })

  it('sends a comment while the action is silent, without losing the next event', async () => {
    vi.useFakeTimers()
    const { promise, resolve } = Promise.withResolvers<void>()
    const response = await answerWith(async function* () {
      await promise
      yield { data: { n: 1 } }
    }).get()
    const reader = response.body!.getReader()
    const read = async () => new TextDecoder().decode((await reader.read()).value)

    const silent = read()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await silent).toBe(':\n\n')
    const event = read()
    resolve()
    expect(await event).toBe('data: {"n":1}\n\n')
  })

  it('refuses a wrong keepAliveMs', () => {
    expect(() => events(Tick, { keepAliveMs: Number.NaN })).toThrow('keepAliveMs must be a positive number')
    expect(() => events(Tick, { keepAliveMs: 0 })).toThrow('keepAliveMs must be a positive number')
  })

  it('describes the data of one event in OpenAPI', async () => {
    const { app } = answerWith(() => undefined)
    expect(await openapi({ app, info: { title: 't', version: '1' } })).toMatchObject({
      paths: { '/': { get: { responses: { 200: { content: { 'text/event-stream': { schema: { allOf: [{ type: 'object' }] } } } } } } } },
    })
  })
})
