import { describe, expect, it, vi } from 'vitest'
import { GET, Ok, createApp, json } from 'ruzo'
import { mountOpenApi } from 'ruzo/openapi'
import type { MountOptions } from 'ruzo/openapi'
import { createActions } from 'ruzo/standard-schema'
import { send } from '../core/helpers.ts'

const routes = { a: { one: GET('/one') } }
const inner = createApp({ routes, controllers: { a: { one: createActions<{}>().Public.returns({ 200: json }).handle(() => Ok(1)) } }, services: () => ({}) })
const mount = (options: Partial<MountOptions>) =>
  mountOpenApi(inner, { path: '/openapi.json', enabled: true, document: () => ({ openapi: '3.1.1' }), ...options })
const request = { method: 'GET', url: '/openapi.json' }

describe('mountOpenApi', () => {
  it('serves the document, loads it once, and leaves other paths alone', async () => {
    const document = vi.fn(async () => ({ openapi: '3.1.1' }))
    const server = mount({ document })

    expect((await send(server, routes.a.one())).body).toBe(1)
    expect(document).not.toHaveBeenCalled()
    expect((await send(server, request)).body).toEqual({ openapi: '3.1.1' })
    await send(server, request)
    expect(document).toHaveBeenCalledOnce()
  })

  it('answers 404 and loads nothing when it is off', async () => {
    const document = vi.fn(() => ({}))

    expect((await send(mount({ enabled: false, document }), request)).status).toBe(404)
    expect(document).not.toHaveBeenCalled()
  })

  it('can decide for each request', async () => {
    const server = mount({ enabled: ({ headers }) => headers.has('x-internal') })

    expect((await send(server, request)).status).toBe(404)
    expect((await send(server, request, { headers: { 'x-internal': '1' } })).status).toBe(200)
  })

  it('tries again after a failed load', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const document = vi.fn(async () => ({})).mockRejectedValueOnce(new Error('missing file'))
    const server = mount({ document })

    expect((await send(server, request)).status).toBe(500)
    expect((await send(server, request)).status).toBe(200)
    log.mockRestore()
  })
})
