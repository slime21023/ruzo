import { describe, expect, it, vi } from 'vitest'
import { defaultLanguage } from '../../../docs/examples/filters.ts'
import { toFetch, withFilters } from '../../../src/index.ts'
import { bodyLimit } from '../../../src/filters/index.ts'

describe('documented request transformation', () => {
  it.each([null, 'fr'])('defaults the language without replacing an existing value: %s', async (language) => {
    const headers = new Headers()
    if (language !== null) headers.set('accept-language', language)
    const request = new Request('https://example.test/path?q=1', { headers })
    const app = toFetch(defaultLanguage((req) => {
      expect(req.url).toBe(request.url)
      expect(req.method).toBe('GET')
      expect(req.body).toBeNull()
      return new Response(req.headers.get('accept-language'))
    }))
    expect(await (await app.fetch(request)).text()).toBe(language ?? 'en')
    expect(request.headers.get('accept-language')).toBe(language)
  })

  it.each(['{"message":"你好"}', new Uint8Array([0, 128, 255])])('preserves POST body bytes', async (body) => {
    const request = new Request('https://example.test/path?q=1', { method: 'POST', body })
    const expected = new Uint8Array(await request.clone().arrayBuffer())
    const app = toFetch(withFilters(async (req) => {
      expect(req.method).toBe('POST')
      expect(req.url).toBe(request.url)
      return new Response(await req.arrayBuffer())
    }, bodyLimit({ maxBytes: 64 * 1024 }), defaultLanguage))
    expect(new Uint8Array(await (await app.fetch(request)).arrayBuffer())).toEqual(expected)
  })

  it.each([65536, 65537])('enforces the documented size limit: %i bytes', async (length) => {
    const handler = vi.fn(async (req: Request) => new Response(await req.arrayBuffer()))
    const app = toFetch(withFilters(handler, bodyLimit({ maxBytes: 64 * 1024 }), defaultLanguage))
    const response = await app.fetch(new Request('https://example.test/', {
      method: 'POST', body: new Uint8Array(length),
    }))
    expect(response.status).toBe(length === 65536 ? 200 : 413)
    expect(handler).toHaveBeenCalledTimes(length === 65536 ? 1 : 0)
    if (response.ok) expect((await response.arrayBuffer()).byteLength).toBe(length)
  })

  it('forwards cancellation through the derived signal', async () => {
    const controller = new AbortController()
    const app = toFetch(defaultLanguage((req) => {
      controller.abort()
      expect(req.signal.aborted).toBe(true)
      return new Response()
    }))
    await app.fetch(new Request('https://example.test/', { signal: controller.signal }))
  })
})
