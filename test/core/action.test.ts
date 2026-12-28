import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  Accepted, BadRequest, Conflict, Created, Forbidden, GET, NoContent, NotFound, Ok, POST, Refusal, createApp, empty, json, policy, reply,
} from 'ruzo'
import type { Action } from 'ruzo'
import { createActions } from 'ruzo/standard-schema'
import { send } from './helpers.ts'

interface Services { readonly names: readonly string[] }
const { Public, authenticated } = createActions<Services>()
const User = authenticated({
  name: 'user',
  verify({ request }) {
    const name = request.headers.get('authorization')?.slice('Bearer '.length)
    return name === undefined ? undefined : { name }
  },
})
const Name = z.object({ name: z.string().min(1) })
const input = { request: new Request('http://test/'), services: { names: ['ann'] } }

/** Mounts one action at GET and POST /x. */
function mount(action: Action<{}, Services>, onError: (error: unknown) => void = () => {}) {
  const routes = { x: { get: GET('/x'), post: POST('/x') } }
  const server = createApp({ routes, controllers: { x: { get: action, post: action } }, services: () => input.services, onError })
  return { server, get: routes.x.get(), post: routes.x.post() }
}

describe('running an action without HTTP', () => {
  it('returns the Result of its handler', async () => {
    const find = Public.params<{ i: number }>().returns({ 200: Name, 404: json }).handle(({ params, services }) => {
      const name = services.names[params.i]
      return name === undefined ? NotFound('none') : Ok({ name })
    })

    expect(await find.run({ i: 0 }, input)).toMatchObject({ status: 200, body: { name: 'ann' } })
    expect(await find.run({ i: 9 }, input)).toMatchObject({ status: 404 })
  })
})

describe('steps', () => {
  it('run in order and stop at the first Result', async () => {
    const later = vi.fn(() => undefined)
    const action = Public.check(() => Forbidden('no')).check(later).returns({ 200: json, 403: json }).handle(() => Ok(1))

    expect(await action.run({}, input)).toMatchObject({ status: 403, body: 'no' })
    expect(later).not.toHaveBeenCalled()
  })

  it('pass what load() finds to the steps after it', async () => {
    const action = Public.load(() => ({ a: 1 })).load(({ a }) => ({ b: a + 1 })).returns({ 200: json }).handle(({ a, b }) => Ok([a, b]))

    expect(await action.run({}, input)).toMatchObject({ body: [1, 2] })
  })

  it('merge what doc() is given', () => {
    const base = Public.doc({ summary: 'a', deprecated: true })

    expect(base.doc({ summary: 'b' }).returns({ 200: json }).handle(() => Ok(1)).doc).toEqual({ summary: 'b', deprecated: true })
  })
})

type Case = readonly [name: string, value: unknown]
/** Values that a function given to a step may return by mistake. The types refuse them; these tests skip the types. */
const UNEXPECTED: readonly Case[] = [
  ['false', false],
  ['true', true],
  ['text', 'text'],
  ['a list', [1]],
  ['a Response', new Response(null, { status: 403 })],
  ['a class instance', new (class Repository {})()],
]

const NOTHING: readonly Case[] = [['nothing', undefined], ['null', null]]
const NOT_A_CHECK: readonly Case[] = [['null', null], ['a Result written by hand', { status: 403, body: 'no', headers: {} }]]

describe('unexpected values stop the action', () => {
  const run = (steps: (value: () => never) => Action<{}, Services>, value: unknown) =>
    steps((() => value) as () => never).run({}, input)

  it.each([...UNEXPECTED, ...NOTHING])('load() returning %s', async (_, value) => {
    await expect(run((load) => Public.load(load as () => { a: 1 }).returns({ 200: json }).handle(() => Ok(1)), value)).rejects.toThrow(/^load\(\) must/)
  })

  it.each([...UNEXPECTED, ...NOT_A_CHECK])('check() returning %s', async (_, value) => {
    await expect(run((check) => Public.check(check as () => undefined).returns({ 200: json }).handle(() => Ok(1)), value)).rejects.toThrow(/^check\(\) must/)
  })

  it.each([...UNEXPECTED, ...NOTHING])('handle() returning %s', async (_, value) => {
    await expect(run((handler) => Public.returns({ 200: json }).handle(handler), value)).rejects.toThrow(/^handle\(\) must/)
  })

  it.each([
    ['false', false],
    ['true', true],
    ['text', 'text'],
    ['a Response', new Response(null, { status: 401 })],
    ['a Result', Forbidden('no')],
  ])('verify() returning %s', async (_, value) => {
    await expect(run((verify) => authenticated({ name: 'user', verify: verify as () => object }).returns({ 200: json }).handle(() => Ok(1)), value))
      .rejects.toThrow(/^verify\(\) must/)
  })

  it.each(['services', 'params', 'request', 'a'])('load() replacing %s', async (name) => {
    const action = Public.load(() => ({ a: 1 })).load((() => ({ [name]: 2 })) as unknown as () => { b: 1 })
      .returns({ 200: json }).handle(() => Ok(1))

    await expect(action.run({}, input)).rejects.toThrow(`"${name}"`)
  })
})

describe('policies', () => {
  const isAnn = policy('is-ann', ({ user }: { user: { name: string } }) => user.name === 'ann')
  const { server, get } = mount(User.authorize(isAnn).returns({ 200: json }).handle(() => Ok(1)))

  it('answer 401 to strangers, 403 to others, and let the rest through', async () => {
    expect((await send(server, get)).status).toBe(401)
    expect((await send(server, get, { user: 'bob' })).status).toBe(403)
    expect((await send(server, get, { user: 'ann' })).status).toBe(200)
  })

  it('can be tested by calling them', () => {
    expect(isAnn.allows({ user: { name: 'bob' } })).toBe(false)
  })

  it('answer 401 also when verify() returns null, as many databases do', async () => {
    const action = authenticated({ name: 'user', verify: (() => null) as never }).returns({ 200: json }).handle(() => Ok(1))

    expect(await action.run({}, input)).toMatchObject({ status: 401 })
  })

  it('cannot call a way of signing in "public"', () => {
    expect(() => authenticated({ name: 'public', verify: () => ({}) })).toThrow('"public" is reserved')
  })

  it('refuse anything but true', async () => {
    const action = Public.authorize(policy('odd', (() => 'yes') as never)).returns({ 200: json }).handle(() => Ok(1))

    expect(await action.run({}, input)).toBeInstanceOf(Refusal)
  })
})

describe('body', () => {
  const echo = mount(User.body(Name, { maxBytes: 50 }).returns({ 200: json }).handle(({ body }) => Ok(body)))

  it('passes the checked value', async () => {
    expect((await send(echo.server, echo.post, { user: 'ann', json: { name: 'n', extra: 1 } })).body).toEqual({ name: 'n' })
  })

  it('answers 422 and says where the problem is', async () => {
    expect(await send(echo.server, echo.post, { user: 'ann', json: { name: '' } })).toMatchObject({
      status: 422,
      headers: expect.any(Headers),
      body: { title: 'Unprocessable Content', status: 422, errors: [{ path: ['name'] }] },
    })
  })

  it('answers 422 for text that is not JSON', async () => {
    const response = await echo.server.fetch(new Request('http://test/x', {
      method: 'POST', body: '{', headers: { 'content-type': 'application/json', authorization: 'Bearer ann' },
    }))

    expect([response.status, await response.json()]).toMatchObject([422, { errors: [{ message: 'Invalid JSON' }] }])
  })

  it.each([
    ['in other letters and with parameters', 'Application/JSON ; charset=utf-8', 200],
    ['that only starts the same', 'application/json5', 415],
    ['that is missing', undefined, 415],
  ])('checks a content type %s', async (_name, type, status) => {
    const headers = { authorization: 'Bearer ann', ...(type === undefined ? {} : { 'content-type': type }) }
    const body = new TextEncoder().encode('{"name":"n"}') // Text would bring a content type of its own.

    expect((await echo.server.fetch(new Request('http://test/x', { method: 'POST', body, headers }))).status).toBe(status)
  })

  it('answers 415 for another content type and names the right one', async () => {
    const headers = { 'content-type': 'text/plain' }

    expect(await send(echo.server, echo.post, { user: 'ann', json: { name: 'n' }, headers }))
      .toMatchObject({ status: 415, body: { errors: [{ message: 'Expected the content type application/json' }] } })
  })

  it('answers 413 above the limit, but only to signed-in users', async () => {
    const large = { name: 'n'.repeat(100) }

    expect((await send(echo.server, echo.post, { user: 'ann', json: large })).status).toBe(413)
    expect((await send(echo.server, echo.post, { json: large })).status).toBe(401)
  })

  it('accepts a body of exactly the limit', async () => {
    const wrapper = JSON.stringify({ name: '' }).length

    expect((await send(echo.server, echo.post, { user: 'ann', json: { name: 'n'.repeat(50 - wrapper) } })).status).toBe(200)
    expect((await send(echo.server, echo.post, { user: 'ann', json: { name: 'n'.repeat(51 - wrapper) } })).status).toBe(413)
  })

  it('uses the limit of the app, and 1 MiB without one', async () => {
    const routes = { x: { post: POST('/x') } }
    const controllers = { x: { post: Public.body(Name).returns({ 200: json }).handle(() => Ok(1)) } }
    const strict = createApp({ routes, controllers, services: () => input.services, maxBodyBytes: 20 })
    const standard = createApp({ routes, controllers, services: () => input.services })
    const sized = (length: number) => ({ json: { name: 'n'.repeat(length) } })

    expect((await send(strict, routes.x.post(), sized(20))).status).toBe(413)
    expect((await send(standard, routes.x.post(), sized(1_000_000))).status).toBe(200)
    expect((await send(standard, routes.x.post(), sized(1_100_000))).status).toBe(413)
  })

  it('refuses a limit that would not limit anything', () => {
    expect(() => Public.body(Name, { maxBytes: Number.NaN })).toThrow(TypeError)
  })

  it('can be read only once', () => {
    expect(() => Public.body(Name).body(Name)).toThrow(TypeError)
  })
})

describe('answers', () => {
  it('drop fields that the schema does not declare', async () => {
    const row = { name: 'n', secret: 's' }
    const { server, get } = mount(Public.returns({ 200: Name }).handle(() => Ok(row)))

    expect((await send(server, get)).body).toEqual({ name: 'n' })
  })

  it('may be any JSON, unchecked', async () => {
    const { server, get } = mount(Public.returns({ 200: json }).handle(() => Ok({ any: [1, null] })))

    expect((await send(server, get)).body).toEqual({ any: [1, null] })
  })

  it.each([
    ['a Promise', { row: { a: Promise.resolve(1) } }, /\/row\/a: Found a Promise/],
    ['a Promise as the body', Promise.resolve(1), /Found a Promise/],
    ['a Map', { list: [new Map()] }, /\/list\/0: A Map/],
    ['a Set', new Set(), /A Set/],
  ])('refuse %s as JSON, which would arrive as {}', async (_, body, message) => {
    const errors: unknown[] = []
    const { server, get } = mount(Public.returns({ 200: json }).handle(() => Ok(body)), (error) => errors.push(error))

    expect((await send(server, get)).status).toBe(500)
    expect(errors).toEqual([expect.objectContaining({ message: expect.stringMatching(message) })])
  })

  it('keep values that know their JSON form', async () => {
    const { server, get } = mount(Public.returns({ 200: json }).handle(() => Ok({ at: new Date(0) })))

    expect((await send(server, get)).body).toEqual({ at: '1970-01-01T00:00:00.000Z' })
  })

  it.each([
    ['Ok', Ok, 200], ['Created', Created, 201], ['Accepted', Accepted, 202], ['BadRequest', BadRequest, 400],
    ['Forbidden', Forbidden, 403], ['NotFound', NotFound, 404], ['Conflict', Conflict, 409],
  ])('created with %s have its status, body and headers', async (_name, create, status) => {
    const { server, get } = mount(Public.returns({ [status]: json }).handle((() => create('text', { headers: { 'x-a': '1' } })) as never))
    const answer = await send(server, get)

    expect([answer.status, answer.body, answer.headers.get('x-a')]).toEqual([status, 'text', '1'])
  })

  it.each([[204, json], [304, Name], [99, json], [600, json]])('cannot declare %s with the given content', (status, schema) => {
    expect(() => Public.returns({ [status]: schema } as { 200: typeof json })).toThrow(TypeError)
  })

  it('may have no content', async () => {
    const { server, get } = mount(Public.returns({ 204: empty }).handle(() => NoContent()))
    const { status, headers, body } = await send(server, get)

    expect([status, headers.get('content-type'), body]).toEqual([204, null, undefined])
  })

  it('carry extra headers, also repeated ones', async () => {
    const { server, get } = mount(Public.returns({ 200: json }).handle(() =>
      Ok(1, { headers: { 'cache-control': 'no-store', 'set-cookie': ['a=1', 'b=2'], 'Content-Type': 'application/geo+json' } })))
    const { headers } = await send(server, get)

    expect(headers.get('cache-control')).toBe('no-store')
    expect(headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(headers.get('content-type')).toBe('application/geo+json')
  })

  it.each([
    ['an undeclared status', Public.returns({ 200: json }).handle((() => reply(202, 1)) as never)],
    ['a body that does not fit', Public.returns({ 200: Name }).handle((() => Ok({ name: 5 })) as never)],
    ['nothing', Public.returns({ 200: json }).handle((() => undefined) as never)],
    ['content for a status without any', Public.returns({ 204: empty }).handle((() => reply(204, 'text')) as never)],
    ['undefined as JSON', Public.returns({ 200: json }).handle(() => Ok(undefined))],
  ])('become a reported 500 when the handler returns %s', async (_, action) => {
    const errors: unknown[] = []
    const { server, get } = mount(action, (error) => errors.push(error))

    expect((await send(server, get)).body).toEqual({ title: 'Internal Server Error', status: 500 })
    expect(errors).toHaveLength(1)
  })
})

describe('schemas of another library', () => {
  it('are refused when the action is defined', () => {
    expect(() => Public.body({ type: 'object' } as never)).toThrow(TypeError)
  })
})
