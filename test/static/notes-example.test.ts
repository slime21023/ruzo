import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { App } from 'ruzo'

let app: App
beforeAll(async () => {
  vi.stubEnv('SESSION_SECRET', 's'.repeat(32))
  app = (await import('../../examples/notes/app.ts')).default
  await app.ready()
})

const send = async (path: string, form?: Record<string, string>, headers: Record<string, string> = {}) => {
  const response = await app.fetch(new Request(`http://test${path}`, {
    headers: { accept: 'text/html', ...headers },
    ...(form ? { method: 'POST', body: new URLSearchParams(form) } : {}),
  }))
  return { status: response.status, location: response.headers.get('location'), cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '', text: await response.text() }
}

describe('the notes example', () => {
  it('signs in, adds, shows and removes a note', async () => {
    expect(await send('/')).toMatchObject({ status: 303, location: '/sign-in' })
    expect((await send('/sign-in', { name: ' ' })).text).toContain('Expected some text')
    const { location, cookie } = await send('/sign-in', { name: 'ann' })
    expect(location).toBe('/')

    await send('/notes', { text: '<b>' }, { cookie })
    expect((await send('/', undefined, { cookie })).text).toContain('<li>&lt;b&gt;')
    expect(await send('/notes/1/remove', {}, { cookie: (await send('/sign-in', { name: 'bob' })).cookie })).toMatchObject({ status: 403 })
    expect(await send('/notes/1/remove', {}, { cookie, 'sec-fetch-site': 'cross-site' })).toMatchObject({ status: 403 })
    expect(await send('/notes/1/remove', {}, { cookie })).toMatchObject({ status: 303 })
    expect(await send('/notes/1/remove', {}, { cookie })).toMatchObject({ status: 404 })
  })

  it('serves its style sheet', async () => {
    expect((await send('/assets/site.css')).status).toBe(200)
  })
})
