import { describe, expect, it, vi } from 'vitest'
import { GET, NotFound, Ok, POST, createApp, empty, int, json, reply, str } from 'ruzo'
import type { Filter } from 'ruzo'
import { attempt, file, form } from 'ruzo/formats'
import { openapi } from 'ruzo/openapi'
import { createActions } from 'ruzo/standard-schema'
import { SeeOther, errorPages, html, page } from 'ruzo/web'
import type { RenderErrorPage } from 'ruzo/web'

const routes = {
  pages: { login: GET('/login'), show: GET('/items/:id', { params: { id: int } }), create: POST('/items'), upload: POST('/upload'), missing: GET('/missing'), secret: GET('/secret') },
}
const { Public, authenticated } = createActions<{}>()
const Page = Public.doc({ hidden: true })

function create(filters: readonly Filter[] = [], onError = vi.fn<(error: unknown) => void>()) {
  const app = createApp({
    routes, filters, onError, services: () => ({}),
    controllers: {
      pages: {
        login: Page.returns({ 200: page }).handle(() => Ok(html`Login`)),
        show: Page.params<{ id: number }>().returns({ 200: page }).handle(({ params }) => Ok(html`Item ${params.id}`)),
        create: Page.body(attempt(form({ name: str, count: int }))).returns({ 303: empty, 422: json }).handle(({ body }) =>
          body.ok ? SeeOther(routes.pages.show({ id: body.value.count }), { headers: { 'x-a': '1' } }) : reply(422, body)),
        upload: Page.body(attempt(form({ name: int, photo: file({ maxBytes: 10 }) }))).returns({ 200: json }).handle(({ body }) => Ok(body.ok || body)),
        missing: Public.returns({ 404: json }).handle(() => NotFound('own answer')),
        secret: authenticated({ name: 'session', verify: () => undefined }).doc({ hidden: true }).returns({ 200: page }).handle(() => Ok(html``)),
      },
    },
  })
  return { app, onError, send: (path: string, init?: RequestInit) => app.fetch(new Request(`http://test${path}`, init)) }
}

describe('attempt', () => {
  it('gives the values, or what is wrong together with the text sent', async () => {
    const { send } = create()
    const good = await send('/items', { method: 'POST', body: new URLSearchParams('name=a&count=2') })
    const bad = await send('/items', { method: 'POST', body: new URLSearchParams('name=%3Cb%3E&count=x&other=1') })

    expect([good.status, good.headers.get('location'), good.headers.get('x-a')]).toEqual([303, '/items/2', '1'])
    expect([bad.status, await bad.json()]).toEqual([422, { ok: false, errors: { count: 'Expected an integer' }, texts: { name: '<b>', count: 'x' } }])
  })

  it('leaves the text of files blank, and keeps their size limit', async () => {
    const body = new FormData()
    body.set('name', 'x')
    body.set('photo', new File(['x'.repeat(11)], 'p'))
    const response = await create().send('/upload', { method: 'POST', body })

    expect(await response.json()).toEqual({
      ok: false, errors: { name: 'Expected an integer', photo: 'Expected at most 10 bytes' }, texts: { name: 'x', photo: '' },
    })
    body.set('name', 'x'.repeat(1024 * 1024 + 100))
    expect((await create().send('/upload', { method: 'POST', body })).status).toBe(413)
  })
})

describe('SeeOther', () => {
  it('refuses a route that a browser would not reach', () => {
    expect(() => SeeOther(routes.pages.create())).toThrow('SeeOther() needs a GET route, not POST /items')
  })
})

describe('errorPages', () => {
  const browser = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }
  const pages = errorPages(({ status, request }) =>
    status === 401 ? SeeOther(routes.pages.login()) : html`<h1>${status}</h1>${new URL(request.url).pathname}`)

  it('shows errors as pages to browsers and as JSON to others', async () => {
    const { send } = create([pages])
    const shown = await send('/<b>', { headers: browser })
    const problem = await send('/nothing')

    expect([shown.status, shown.headers.get('content-type'), shown.headers.get('vary')]).toEqual([404, 'text/html; charset=utf-8', 'accept'])
    expect(await shown.text()).toBe('<h1>404</h1>/%3Cb%3E')
    expect([problem.status, problem.headers.get('vary'), await problem.json()]).toEqual([404, 'accept', { title: 'Not Found', status: 404 }])
  })

  it('can send browsers to another page, and keeps other headers', async () => {
    const { send } = create([pages])
    const redirected = await send('/secret', { headers: browser })
    const wrongMethod = await send('/items', { headers: browser })

    expect([redirected.status, redirected.headers.get('location'), await redirected.text()]).toEqual([303, '/login', ''])
    expect([wrongMethod.status, wrongMethod.headers.get('allow')]).toEqual([405, 'POST'])
  })

  it('leaves the answers of actions alone', async () => {
    expect(await (await create([pages]).send('/missing', { headers: browser })).json()).toBe('own answer')
  })

  it.each([['undefined', undefined], ['text', '<p>'], ['a Response', new Response('x')], ['another Result', Ok('x')]])('refuses %s from the function', async (_name, value) => {
    const { send, onError } = create([errorPages((() => value) as unknown as RenderErrorPage)])

    expect((await send('/nothing', { headers: browser })).status).toBe(500)
    expect(String(onError.mock.calls[0]?.[0])).toContain('errorPages() needs html`…` or SeeOther()')
  })
})

it('hidden actions do not appear in OpenAPI', async () => {
  const document = await openapi({ app: create().app, info: { title: 't', version: '1' } }) as { paths: object }

  expect(Object.keys(document.paths)).toEqual(['/missing'])
  expect(JSON.stringify(document)).not.toContain('hidden')
})
