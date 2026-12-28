import { describe, expect, it, vi } from 'vitest'
import { GET, Ok, createApp, json } from 'ruzo'
import type { Filter } from 'ruzo'
import { openApiDocument } from 'ruzo/openapi'
import type { OpenApiDocumentOptions } from 'ruzo/openapi'
import { createActions } from 'ruzo/standard-schema'
import { send } from '../core/helpers.ts'

const routes = { a: { one: GET('/one') } }
const one = createActions<{}>().Public.returns({ 200: json }).handle(() => Ok(1))
const request = { method: 'GET', url: '/openapi.json' }

function create(options: Partial<OpenApiDocumentOptions>, { before = [], onError = () => {} }: { before?: Filter[]; onError?: () => void } = {}) {
  const serveDocument = openApiDocument({ path: '/openapi.json', enabled: true, document: () => ({ openapi: '3.1.1' }), ...options })
  return createApp({ routes, controllers: { a: { one } }, services: () => ({}), filters: [...before, serveDocument], onError })
}

describe('openApiDocument', () => {
  it('serves the document, loads it once, and leaves other paths alone', async () => {
    const document = vi.fn(async () => ({ openapi: '3.1.1' }))
    const server = create({ document })

    expect((await send(server, routes.a.one())).body).toBe(1)
    expect(document).not.toHaveBeenCalled()
    expect((await send(server, request)).body).toEqual({ openapi: '3.1.1' })
    expect((await send(server, { ...request, method: 'HEAD' })).status).toBe(200)
    expect(document).toHaveBeenCalledOnce()
  })

  it('answers 404 and loads nothing when it is off', async () => {
    const document = vi.fn(() => ({}))

    expect((await send(create({ enabled: false, document }), request)).status).toBe(404)
    expect(document).not.toHaveBeenCalled()
  })

  it('stays off for a setting that is not a boolean', async () => {
    expect((await send(create({ enabled: 'false' as never }), request)).status).toBe(404)
  })

  it('can decide for each request', async () => {
    const server = create({ enabled: ({ headers }) => headers.has('x-internal') })

    expect((await send(server, request)).status).toBe(404)
    expect((await send(server, request, { headers: { 'x-internal': '1' } })).status).toBe(200)
  })

  it('is seen by the filters before it', async () => {
    const cors: Filter = async (inner, next) => {
      const response = await next(inner)
      response.headers.set('access-control-allow-origin', '*')
      return response
    }

    expect((await send(create({}, { before: [cors] }), request)).headers.get('access-control-allow-origin')).toBe('*')
  })

  it('reports a failed load and tries again', async () => {
    const onError = vi.fn()
    const server = create({ document: vi.fn(async () => ({})).mockRejectedValueOnce(new Error('missing file')) }, { onError })

    expect((await send(server, request)).status).toBe(500)
    expect(onError).toHaveBeenCalledOnce()
    expect((await send(server, request)).status).toBe(200)
  })
})
