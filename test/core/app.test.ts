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

  it('are all loaded and checked by ready(), without creating services', async () => {
    const create = vi.fn(services)
    const operations = await createApp({ routes, controllers: { a: async () => controller }, services: create }).ready()

    expect(operations.map(({ name, route }) => [name, route.pattern])).toEqual([['a.one', '/one'], ['a.boom', '/boom']])
    expect(create).not.toHaveBeenCalled()
  })

  it('make ready() fail when an action is missing', async () => {
    const server = createApp({ routes, controllers: { a: { one: controller.one } as never }, services })

    await expect(server.ready()).rejects.toThrow('a.boom has no action')
  })
})

describe('services', () => {
  it('are created for each matched request, possibly asynchronously', async () => {
    let id = 0
    const server = createApp({ routes, controllers: { a: controller }, services: async () => ({ id: ++id }) })
    await send(server, { method: 'GET', url: '/none' })

    expect((await send(server, routes.a.one())).body).toBe(1)
    expect((await send(server, routes.a.one())).body).toBe(2)
  })
})

describe('errors', () => {
  it('are reported and answered without their message', async () => {
    const onError = vi.fn()
    const server = createApp({ routes, controllers: { a: controller }, services, onError })
    const { status, body } = await send(server, routes.a.boom())

    expect([status, body]).toEqual([500, { title: 'Internal Server Error', status: 500 }])
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('private detail'), expect.any(Request))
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

  it('answer 500 when they fail', async () => {
    expect((await send(create(() => { throw new Error('x') }), routes.a.one())).status).toBe(500)
  })
})
