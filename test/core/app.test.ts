import { describe, expect, it, vi } from 'vitest'
import { GET, Ok, createApp, json } from 'ruzo'
import type { Filter } from 'ruzo'
import { createActions } from 'ruzo/standard-schema'
import { send } from './helpers.ts'

const { Public } = createActions<{ readonly id: number }>()
const routes = { a: { one: GET('/one'), boom: GET('/boom') } }
const controller = {
  one: Public.returns({ 200: json }).handle(({ services }) => Ok(services.id)),
  boom: Public.returns({ 200: json }).handle(() => { throw new Error('private detail') }),
}
const services = () => ({ id: 1 })

describe('controllers', () => {
  it('can be loaded on first use', async () => {
    const load = vi.fn(async () => controller)
    const server = createApp({ routes, controllers: { a: load }, services })

    expect(load).not.toHaveBeenCalled()
    expect((await send(server, routes.a.one())).body).toBe(1)
  })

  it('are all loaded and checked by operations(), without creating services', async () => {
    const create = vi.fn(services)
    const operations = await createApp({ routes, controllers: { a: async () => controller }, services: create }).operations()

    expect(operations.map(({ name, route }) => [name, route.pattern])).toEqual([['a.one', '/one'], ['a.boom', '/boom']])
    expect(create).not.toHaveBeenCalled()
  })

  it('make operations() fail when an action is missing', async () => {
    const server = createApp({ routes, controllers: { a: { one: controller.one } as never }, services })

    await expect(server.operations()).rejects.toThrow('a.boom has no action for GET /boom')
  })

  it('make operations() report both sides of a renamed action', async () => {
    const renamed = { one: controller.one, bomo: controller.boom }
    const server = createApp({ routes, controllers: { a: renamed as never }, services })

    await expect(server.operations()).rejects.toThrow('a.boom has no action for GET /boom\na.bomo is an action without a route')
  })

  it('make operations() fail when an action has no route', async () => {
    const withExtra = { ...controller, helper: () => 1, forgotten: Public.returns({ 200: json }).handle(() => Ok(1)) }
    const server = createApp({ routes, controllers: { a: withExtra }, services })

    await expect(server.operations()).rejects.toThrow('a.forgotten is an action without a route')
  })

  it('may share an action that only one of them routes', async () => {
    const shared = { v1: { one: GET('/v1') }, v2: { one: GET('/v2'), boom: GET('/boom') } }
    const server = createApp({ routes: shared, controllers: { v1: controller, v2: controller }, services })

    expect(await server.operations()).toHaveLength(3)
  })
})

describe('services', () => {
  it('are created once, also for requests that arrive together', async () => {
    const create = vi.fn(async () => ({ id: 7 }))
    const server = createApp({ routes, controllers: { a: controller }, services: create })
    const answers = await Promise.all([send(server, routes.a.one()), send(server, routes.a.one())])

    expect(answers.map(({ body }) => body)).toEqual([7, 7])
    expect(create).toHaveBeenCalledOnce()
  })

  it('are created by ready(), which fails when they do, and tried again later', async () => {
    const create = vi.fn(services).mockImplementationOnce(() => { throw new Error('no database') })
    const server = createApp({ routes, controllers: { a: controller }, services: create })

    await expect(server.ready()).rejects.toThrow('no database')
    await server.ready()
    expect((await send(server, routes.a.one())).body).toBe(1)
    expect(create).toHaveBeenCalledTimes(2)
  })
})

describe('errors', () => {
  it('answer 400 to a URL without a host, which Bun passes when the client sent an invalid one', async () => {
    const request = new Request('http://test/one')
    Object.defineProperty(request, 'url', { value: '/one' })
    const onError = vi.fn()
    const response = await createApp({ routes, controllers: { a: controller }, services, onError }).fetch(request)

    expect([response.status, await response.json()]).toEqual([400, { title: 'Bad Request', status: 400 }])
    expect(onError).not.toHaveBeenCalled()
  })

  it('are reported and answered without their message', async () => {
    const onError = vi.fn()
    const server = createApp({ routes, controllers: { a: controller }, services, onError })
    const { status, body } = await send(server, routes.a.boom())

    expect([status, body]).toEqual([500, { title: 'Internal Server Error', status: 500 }])
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      new Error('private detail'),
      { request: expect.any(Request), target: expect.objectContaining({ name: 'a.boom' }) },
    )
  })

  it('name the action by default', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await send(createApp({ routes, controllers: { a: controller }, services }), routes.a.boom())

    expect(log).toHaveBeenCalledExactlyOnceWith('a.boom failed:', new Error('private detail'))
    log.mockRestore()
  })

  it('in onError itself still give an answer', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onError = () => { throw new Error('logger down') }
    const server = createApp({ routes, controllers: { a: controller }, services, onError })

    expect((await send(server, routes.a.boom())).status).toBe(500)
    log.mockRestore()
  })
})

describe('filters', () => {
  const create = (...filters: Filter[]) => createApp({ routes, controllers: { a: controller }, services, filters, onError: () => {} })

  it('wrap each other, the first outermost', async () => {
    const order: string[] = []
    const named = (name: string): Filter => async (request, next) => {
      order.push(`${name} in`)
      const response = await next(request)
      order.push(`${name} out`)
      return response
    }
    await send(create(named('a'), named('b')), routes.a.one())

    expect(order).toEqual(['a in', 'b in', 'b out', 'a out'])
  })

  it('see the target, unmatched requests and failed actions', async () => {
    const seen: unknown[] = []
    const server = create(async (request, next, target) => {
      const response = await next(request)
      seen.push([target?.name, response.status])
      return response
    })
    for (const url of ['/one', '/none', '/boom']) await send(server, { method: 'GET', url })

    expect(seen).toEqual([['a.one', 200], [undefined, 404], ['a.boom', 500]])
  })

  it('may answer without calling the action, even for a method no route has', async () => {
    const preflight: Filter = (request, next) => request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : next(request)

    expect((await send(create(preflight), { method: 'OPTIONS', url: '/one' })).status).toBe(204)
  })

  it('may replace the request', async () => {
    const echo = { x: { show: GET('/x') } }
    const server = createApp({
      routes: echo,
      controllers: { x: { show: Public.returns({ 200: json }).handle(({ request }) => Ok(request.headers.get('x-id'))) } },
      services,
      filters: [(request, next) => next(new Request(request, { headers: { 'x-id': '7' } }))],
    })

    expect((await send(server, echo.x.show())).body).toBe('7')
  })

  it.each([
    ['URL', (request: Request) => new Request('http://test/boom', request)],
    ['method', (request: Request) => new Request(request, { method: 'POST' })],
  ])('get an error when they change the %s, which would not change the route', async (_, change) => {
    const onError = vi.fn()
    const server = createApp({
      routes, controllers: { a: controller }, services, onError, filters: [(request, next) => next(change(request))],
    })

    expect((await send(server, routes.a.one())).status).toBe(500)
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: expect.stringContaining('filter') }), expect.anything())
  })

  it('answer 500 when they fail', async () => {
    expect((await send(create(() => { throw new Error('x') }), routes.a.one())).status).toBe(500)
  })
})

describe('maxBodyBytes', () => {
  it.each([Number.NaN, -1, '1mb'])('refuses %s, which would not limit anything', (maxBodyBytes) => {
    expect(() => createApp({ routes, controllers: { a: controller }, services, maxBodyBytes: maxBodyBytes as number })).toThrow(TypeError)
  })
})
