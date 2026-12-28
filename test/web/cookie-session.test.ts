import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET, NoContent, Ok, POST, createApp, empty, json } from 'ruzo'
import { createActions } from 'ruzo/standard-schema'
import { cookieSession } from 'ruzo/web'
import type { CookieSessionOptions } from 'ruzo/web'

const SECRET = 's'.repeat(32)
interface User { readonly name: string }
const session = cookieSession<User>({ secret: SECRET, maxAge: 60 })
afterEach(() => { vi.useRealTimers() })

const request = (cookie?: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  new Request('http://app.example/', { ...init, headers: { ...init.headers, ...(cookie === undefined ? {} : { cookie }) } })
const cookieOf = (headers: { 'set-cookie': string }) => headers['set-cookie'].split(';')[0] ?? ''
const start = async (of = session, user: User = { name: 'änn' }) => cookieOf(await of.write(request(), user))

describe('cookieSession', () => {
  it('gives back what was written, among other cookies', async () => {
    const cookie = await start()
    expect(await session.read(request(`a=1; ${cookie}; xsession=2`))).toEqual({ name: 'änn' })
  })

  it('sets a cookie that scripts and other sites cannot use', async () => {
    expect((await session.write(request(), { name: 'a' }))['set-cookie']).toMatch(/^session=[\w-]+\.[\w-]+; Path=\/; Max-Age=60; HttpOnly; Secure; SameSite=Lax$/)
    expect(session.clear()['set-cookie']).toMatch(/^session=; Path=\/; Max-Age=0; /)
  })

  it('ignores a cookie that is missing, changed or not its own', async () => {
    const cookie = await start()
    const [payload = '', signature = ''] = cookie.slice('session='.length).split('.')
    const forged = btoa('{"value":{"name":"admin"},"expires":9999999999999}')
    const otherSecret = await start(cookieSession<User>({ secret: 'x'.repeat(32), maxAge: 60 }))
    const otherName = await start(cookieSession<User>({ secret: SECRET, maxAge: 60, name: 'other' }))

    for (const value of [
      undefined, 'session=', 'session=.', `session=${payload}`, `session=${payload}.`, `session=${forged}.${signature}`,
      `session=${payload}.%%%`, otherSecret, otherName.replace('other=', 'session='),
    ]) expect(await session.read(request(value))).toBeUndefined()
  })

  it('expires, whatever the browser does with the cookie', async () => {
    vi.useFakeTimers()
    const cookie = await start()
    vi.advanceTimersByTime(59_999)
    expect(await session.read(request(cookie))).toBeDefined()
    vi.advanceTimersByTime(1)
    expect(await session.read(request(cookie))).toBeUndefined()
  })

  it('accepts cookies signed with an earlier secret', async () => {
    const renewed = cookieSession<User>({ secret: ['n'.repeat(32), SECRET], maxAge: 60 })

    expect(await renewed.read(request(await start()))).toEqual({ name: 'änn' })
    expect(await session.read(request(await start(renewed)))).toBeUndefined()
  })

  it('refuses values a cookie cannot carry', async () => {
    await expect(session.write(request(), { name: 'x'.repeat(4000) })).rejects.toThrow('too large for a cookie')
    await expect(session.write(request(), undefined as never)).rejects.toThrow('must be an object, not undefined')
  })

  it.each<[string, Partial<CookieSessionOptions>, string]>([
    ['a missing secret', { secret: undefined as never }, 'at least 32 characters'],
    ['a short secret', { secret: 'secret' }, 'at least 32 characters'],
    ['a short earlier secret', { secret: [SECRET, ''] }, 'at least 32 characters'],
    ['no secrets', { secret: [] }, 'at least 32 characters'],
    ['a maxAge of zero', { maxAge: 0 }, 'maxAge in whole seconds'],
    ['a negative maxAge', { maxAge: -1 }, 'maxAge in whole seconds'],
    ['no maxAge', { maxAge: Number.NaN }, 'maxAge in whole seconds'],
    ['a wrong name', { name: 'a b' }, 'cannot name a cookie'],
  ])('refuses %s when it is created', (_name, options, message) => {
    expect(() => cookieSession({ secret: SECRET, maxAge: 60, ...options })).toThrow(message)
  })
})

describe('requests from other sites', () => {
  const { Public, authenticated } = createActions<{}>()
  const SignedIn = authenticated({ name: 'session', verify: (context) => session.read(context.request) })
  const onError = vi.fn<() => void>()
  const app = createApp({
    routes: { a: { show: GET('/'), change: POST('/'), signIn: POST('/sign-in') } },
    controllers: {
      a: {
        show: SignedIn.returns({ 200: json }).handle(({ user }) => Ok(user.name)),
        change: SignedIn.returns({ 200: json }).handle(() => Ok('changed')),
        signIn: Public.returns({ 204: empty }).handle(async (context) => NoContent({ headers: await session.write(context.request, { name: 'a' }) })),
      },
    },
    services: () => ({}),
    onError,
  })
  const send = async (method: string, path: string, headers: Record<string, string>, cookie?: string) =>
    app.fetch(new Request(`http://app.example${path}`, { method, headers: { ...headers, ...(cookie === undefined ? {} : { cookie }) } }))

  it.each<[string, Record<string, string>, number]>([
    ['the same origin', { 'sec-fetch-site': 'same-origin', origin: 'http://app.example' }, 200],
    ['the user, for example with a bookmark', { 'sec-fetch-site': 'none' }, 200],
    ['a client that is no browser', {}, 200],
    ['an older browser on this site', { origin: 'https://app.example' }, 200],
    ['another site', { 'sec-fetch-site': 'cross-site' }, 403],
    ['another subdomain', { 'sec-fetch-site': 'same-site' }, 403],
    ['an unknown place', { 'sec-fetch-site': 'new-value' }, 403],
    ['an older browser on another site', { origin: 'https://evil.example' }, 403],
    ['an older browser on another port', { origin: 'http://app.example:81' }, 403],
    ['a sandboxed page', { origin: 'null' }, 403],
  ])('a change from %s', async (_name, headers, status) => {
    const cookie = await start()

    expect((await send('POST', '/', headers, cookie)).status).toBe(status)
    expect((await send('POST', '/sign-in', headers)).status).toBe(status === 200 ? 204 : 403)
    expect((await send('GET', '/', headers, cookie)).status).toBe(200)
    expect(onError).not.toHaveBeenCalled()
  })

  it('says why it was refused, but only to those who are signed in', async () => {
    const headers = { 'sec-fetch-site': 'cross-site' }
    expect(await (await send('POST', '/', headers, await start())).json()).toMatchObject({ errors: [{ message: 'Expected a request from this site' }] })
    expect((await send('POST', '/', headers)).status).toBe(401)
  })
})
