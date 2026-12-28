import { describe, expect, it, vi } from 'vitest'
import { DELETE, GET, Ok, POST, createApp, json } from 'ruzo'
import type { Filter } from 'ruzo'
import { accessLog, cors, requestId, securityHeaders } from 'ruzo/filters'
import type { AccessLogEntry, CorsOptions, SecurityHeadersOptions } from 'ruzo/filters'
import { createActions } from 'ruzo/standard-schema'

const { Public } = createActions<{}>()
const routes = {
  items: { list: GET('/items'), create: POST('/items'), remove: DELETE('/items/:id'), fail: GET('/fail'), cached: GET('/cached') },
}

function create(filters: readonly Filter[], onError = vi.fn<(error: unknown, context: { request: Request }) => void>()) {
  const app = createApp({
    routes,
    services: () => ({}),
    filters,
    onError,
    controllers: {
      items: {
        list: Public.returns({ 200: json }).handle(({ request }) => Ok(request.headers.get('x-request-id'))),
        create: Public.returns({ 200: json }).handle(async ({ request }) => Ok(await request.text())),
        remove: Public.returns({ 200: json }).handle(() => Ok('removed')),
        fail: Public.returns({ 200: json }).handle(() => { throw new Error('broken') }),
        cached: Public.returns({ 200: json }).handle(() => Ok(1, { headers: { 'Cache-Control': 'max-age=60' } })),
      },
    },
  })
  const send = (path: string, init?: RequestInit) => app.fetch(new Request(`http://test${path}`, init))
  return { send, onError }
}

const APP = 'https://app.example'
const preflight = (origin = APP): RequestInit => ({
  method: 'OPTIONS',
  headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
})
const corsHeaders = (response: Response) =>
  Object.fromEntries([...response.headers].filter(([name]) => name.startsWith('access-control-') || name === 'vary'))

describe('cors', () => {
  it('answers a preflight with the methods of the route table', async () => {
    const response = await create([cors({ origins: [APP], credentials: true })]).send('/items', preflight())

    expect(response.status).toBe(204)
    expect(corsHeaders(response)).toEqual({
      'access-control-allow-origin': APP,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, HEAD, POST',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-max-age': '600',
      vary: 'origin, access-control-request-headers',
    })
  })

  it('lets an allowed origin read answers, also errors', async () => {
    const { send } = create([cors({ origins: [APP], exposedHeaders: ['x-request-id', 'location'] })])
    const expected = {
      'access-control-allow-origin': APP, 'access-control-expose-headers': 'x-request-id, location', vary: 'origin',
    }

    for (const [path, status] of [['/items', 200], ['/fail', 500], ['/missing', 404]] as const) {
      const response = await send(path, { headers: { origin: APP } })
      expect([response.status, corsHeaders(response)]).toEqual([status, expected])
    }
  })

  it.each(['https://evil.example', 'https://app.example.evil.example', 'http://app.example', 'null'])('gives nothing to %s', async (origin) => {
    const { send } = create([cors({ origins: [APP], credentials: true })])

    expect(corsHeaders(await send('/items', { headers: { origin } }))).toEqual({ vary: 'origin' })
    expect(corsHeaders(await send('/items', preflight(origin)))).toEqual({ vary: 'origin, access-control-request-headers' })
  })

  it('allows every origin with "*"', async () => {
    const response = await create([cors({ origins: '*' })]).send('/items', { headers: { origin: 'https://any.example' } })
    expect(corsHeaders(response)).toEqual({ 'access-control-allow-origin': '*' })
  })

  it('leaves a preflight for an unknown path and an ordinary OPTIONS request as they are', async () => {
    const { send } = create([cors({ origins: [APP] })])

    expect((await send('/missing', preflight())).status).toBe(404)
    expect((await send('/items', { method: 'OPTIONS', headers: { origin: APP } })).status).toBe(405)
  })

  it.each<[string, CorsOptions, string]>([
    ['a trailing slash', { origins: ['https://app.example/'] }, 'such as https://app.example, not'],
    ['a default port', { origins: ['https://app.example:443'] }, 'such as https://app.example, not'],
    ['no scheme', { origins: ['app.example'] }, 'expects an origin'],
    ['null', { origins: ['null'] }, 'expects an origin'],
    ['"*" in a list', { origins: ['*'] }, 'expects an origin'],
    ['an empty list', { origins: [] }, 'needs "*" or a list'],
    ['a missing setting', { origins: undefined } as never, 'needs "*" or a list'],
    ['credentials for everyone', { origins: '*', credentials: true }, 'cannot allow credentials'],
    ['a maxAge that is not a number', { origins: '*', maxAge: Number.NaN }, 'maxAge in whole seconds'],
  ])('refuses %s when it is created', (_case, options, message) => {
    expect(() => cors(options)).toThrow(message)
  })
})

describe('requestId', () => {
  it('gives the request and its answer the same new id', async () => {
    const { send } = create([requestId()])
    const response = await send('/items', { headers: { 'x-request-id': 'chosen by the client' } })
    const id = response.headers.get('x-request-id')

    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(await response.json()).toBe(id)
    expect((await send('/items')).headers.get('x-request-id')).not.toBe(id)
  })

  it('keeps the body, and reaches onError', async () => {
    const { send, onError } = create([requestId()])

    expect(await (await send('/items', { method: 'POST', body: 'text' })).json()).toBe('text')
    const failed = await send('/fail')
    expect(onError.mock.calls[0]?.[1].request.headers.get('x-request-id')).toBe(failed.headers.get('x-request-id'))
  })
})

describe('accessLog', () => {
  const record = (order: (log: Filter) => Filter[]) => {
    const entries: AccessLogEntry[] = []
    return { entries, ...create(order(accessLog({ write: (entry) => entries.push(entry) }))) }
  }

  it('writes one entry per answer, without the query', async () => {
    const { send, entries } = record((log) => [log])
    await send('/items?token=secret')
    await send('/missing')
    await send('/fail')

    const common = { method: 'GET', time: expect.stringMatching(/^\d{4}-.*Z$/), duration: expect.any(Number) }
    expect(entries).toEqual([
      { ...common, path: '/items', status: 200, action: 'items.list' },
      { ...common, path: '/missing', status: 404 },
      { ...common, path: '/fail', status: 500, action: 'items.fail' },
    ])
  })

  it.each<[string, (log: Filter) => Filter[]]>([
    ['before', (log) => [log, requestId()]],
    ['after', (log) => [requestId(), log]],
  ])('contains the request id when listed %s requestId', async (_order, order) => {
    const { send, entries } = record(order)
    const response = await send('/items', { headers: { 'x-request-id': 'chosen by the client' } })
    expect(entries[0]?.requestId).toBe(response.headers.get('x-request-id'))
  })

  it('writes a line of JSON to the console by default', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await create([accessLog()]).send('/items')
    const line: unknown = log.mock.calls[0]?.[0]
    log.mockRestore()

    expect(JSON.parse(String(line))).toMatchObject({ path: '/items', status: 200 })
  })
})

describe('securityHeaders', () => {
  it('adds the headers to every answer', async () => {
    const { send } = create([securityHeaders()])

    for (const path of ['/items', '/missing', '/fail']) {
      expect(Object.fromEntries((await send(path)).headers)).toMatchObject({
        'cache-control': 'no-store',
        'content-security-policy': "frame-ancestors 'none'",
        'strict-transport-security': 'max-age=63072000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
      })
    }
  })

  it('keeps what the action set', async () => {
    expect((await create([securityHeaders()]).send('/cached')).headers.get('cache-control')).toBe('max-age=60')
  })

  it('uses other values, and leaves out headers set to false', async () => {
    const { headers } = await create([securityHeaders({ 'content-security-policy': "default-src 'self'", 'x-frame-options': false })]).send('/items')

    expect(headers.get('content-security-policy')).toBe("default-src 'self'")
    expect(headers.has('x-frame-options')).toBe(false)
    expect(headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('refuses unknown names and invalid values when it is created', () => {
    const unknown = { 'x-frame-option': 'DENY' } as SecurityHeadersOptions
    expect(() => securityHeaders(unknown)).toThrow('does not know "x-frame-option"')
    expect(() => securityHeaders({ 'x-frame-options': 'a\nb' })).toThrow(TypeError)
  })
})
