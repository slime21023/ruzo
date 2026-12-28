import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DELETE, GET, Ok, PATCH, POST, PUT, createApp, int, str, json } from 'ruzo'
import { createActions } from 'ruzo/standard-schema'
import { send } from './helpers.ts'

const { Public } = createActions<{}>()
const ok = Public.returns({ 200: json }).handle(() => Ok('ok'))

describe('building a URL', () => {
  it('fills path parameters and leaves out missing query parameters', () => {
    const show = GET('/projects/:id/files/:name', { params: { id: int }, query: { page: int, q: str } })

    expect(show({ id: 7, name: 'a b/c' })).toEqual({ method: 'GET', url: '/projects/7/files/a%20b%2Fc' })
    expect(show({ id: 7, name: 'x', page: 2, q: 'a&b' }).url).toBe('/projects/7/files/x?page=2&q=a%26b')
  })

  it.each(['', '.', '..'])('refuses the path value "%s", which a URL parser would change', (name) => {
    expect(() => GET('/files/:name')({ name })).toThrow(TypeError)
  })
})

describe('defining a route', () => {
  it.each(['projects', '/a?b', '/a#b', '/:a/:a', '/:', '/:1a', '/a/../b'])('rejects the pattern "%s"', (pattern) => {
    expect(() => GET(pattern)).toThrow(TypeError)
  })

  it('rejects a path parameter that the pattern does not have', () => {
    expect(() => GET('/items/:id', { params: { idd: int } as never })).toThrow(/"idd"/)
  })

  it('rejects a query parameter named like a path parameter', () => {
    expect(() => GET('/items/:id', { query: { id: int } as never })).toThrow(/"id"/)
  })

  it('rejects a route that an earlier one always hides', () => {
    const routes = { a: { show: GET('/items/:id'), create: GET('/items/new') } }

    expect(() => createApp({ routes, controllers: { a: { show: ok, create: ok } }, services: () => ({}) })).toThrow(/a\.create.*a\.show/)
  })

  it('accepts a fixed segment written before a parameter', async () => {
    const routes = { a: { create: GET('/items/new'), show: GET('/items/:id') } }
    const server = createApp({
      routes,
      controllers: { a: { create: Public.returns({ 200: json }).handle(() => Ok('create')), show: Public.returns({ 200: json }).handle(() => Ok('show')) } },
      services: () => ({}),
    })

    expect((await send(server, routes.a.create())).body).toBe('create')
    expect((await send(server, routes.a.show({ id: '1' }))).body).toBe('show')
  })
})

describe('methods', () => {
  const routes = { a: { get: GET('/x'), post: POST('/x'), put: PUT('/x'), patch: PATCH('/x'), remove: DELETE('/x') } }
  const answer = (name: string) => Public.returns({ 200: json }).handle(() => Ok(name))
  const server = createApp({
    routes,
    controllers: { a: { get: answer('get'), post: answer('post'), put: answer('put'), patch: answer('patch'), remove: answer('remove') } },
    services: () => ({}),
  })

  it.each([
    ['GET', 'get'], ['POST', 'post'], ['PUT', 'put'], ['PATCH', 'patch'], ['DELETE', 'remove'],
  ] as const)('lead a %s request to its own action', async (method, name) => {
    expect(routes.a[name]()).toEqual({ method, url: '/x' })
    expect((await send(server, { method, url: '/x' })).body).toBe(name)
  })
})

describe('matching a request', () => {
  const routes = {
    a: {
      item: GET('/items/:id', { params: { id: int }, query: { page: int } }),
      add: POST('/items/:id', { params: { id: int } }),
      cafe: GET('/café'),
    },
  }
  const server = createApp({
    routes,
    controllers: {
      a: { item: Public.params<{ id: number; page?: number }>().returns({ 200: json }).handle(({ params }) => Ok(params)), add: ok, cafe: ok },
    },
    services: () => ({}),
  })
  const get = (url: string, method = 'GET') => send(server, { method, url })

  it('passes typed parameters', async () => {
    expect((await get('/items/7?page=2&other=1')).body).toEqual({ id: 7, page: 2 })
  })

  it('reports every invalid parameter with 400', async () => {
    expect(await get('/items/x?page=y')).toMatchObject({
      status: 400,
      body: { status: 400, errors: [{ message: 'Expected an integer', path: ['id'] }, { message: 'Expected an integer', path: ['page'] }] },
    })
  })

  it.each(['/items/9007199254740993', '/items/1.5', '/items/%ff'])('answers 400 for %s', async (url) => {
    expect((await get(url)).status).toBe(400)
  })

  it.each(['/', '/items', '/items/', '/items/7/', '/ITEMS/7'])('answers 404 for %s', async (url) => {
    expect((await get(url)).status).toBe(404)
  })

  it('answers 405 with the methods that exist', async () => {
    const { status, headers } = await get('/items/7', 'DELETE')

    expect(status).toBe(405)
    expect(headers.get('allow')).toBe('GET, HEAD, POST')
  })

  it('answers HEAD like GET but without a body', async () => {
    const { status, headers, body } = await get('/items/7', 'HEAD')

    expect([status, headers.get('content-type'), body]).toEqual([200, 'application/json', undefined])
  })

  it('matches a non-ASCII path in either spelling', async () => {
    expect((await get('/café')).status).toBe(200)
    expect((await get('/caf%C3%A9')).status).toBe(200)
  })

  it('reads back every value that a URL was built from', async () => {
    const echo = { a: { show: GET('/x/:name', { query: { q: str } }) } }
    const echoServer = createApp({
      routes: echo,
      controllers: { a: { show: Public.params<{ name: string; q?: string }>().returns({ 200: json }).handle(({ params }) => Ok(params)) } },
      services: () => ({}),
    })
    const text = fc.string({ unit: 'grapheme' })
    const pathValue = text.filter((value) => !['', '.', '..'].includes(value))

    await fc.assert(fc.asyncProperty(pathValue, text, async (name, q) => {
      expect((await send(echoServer, echo.a.show({ name, q }))).body).toEqual({ name, q })
    }), { seed: 20261228, numRuns: 200 })
  })
})
