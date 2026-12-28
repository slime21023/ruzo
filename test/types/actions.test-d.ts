import { describe, expectTypeOf, it } from 'vitest'
import Type from 'typebox'
import { z } from 'zod'
import { Created, DELETE, Forbidden, GET, NoContent, NotFound, Ok, POST, app, empty, int, json, policy } from 'ruzo'
import type { BodyReader, ReplyWriter } from 'ruzo'
import { actions as standardActions } from 'ruzo/standard-schema'
import { actions } from 'ruzo/typebox'

interface Services { find(id: number): Row | undefined }
interface Row { id: number; owner: string; at: Date }
const { Public, authenticated } = actions<Services>()
const User = authenticated('user', () => ({ name: 'ann' }))
const Instant = Type.Codec(Type.String()).Decode((text) => new Date(text)).Encode((date) => date.toISOString())
const Item = Type.Object({ id: Type.Integer(), at: Instant })
const Message = Type.Object({ message: Type.String() })

describe('routes', () => {
  it('infer parameters from the pattern and the types given', () => {
    const show = GET('/items/:id/:name', { id: int, page: int })

    expectTypeOf(show).parameter(0).toEqualTypeOf<{ id: number; name: string; page?: number }>()
    // @ts-expect-error the id is a number
    show({ id: '1', name: 'x' })
    // @ts-expect-error path parameters are required
    show()
    GET('/items', { page: int })()
  })
})

describe('steps', () => {
  it('make values available to later steps only', () => {
    // @ts-expect-error nobody signed in
    Public.returns().handle((_, { user }) => Ok(user))
    // @ts-expect-error the body was not declared
    Public.returns().handle((_, { body }) => Ok(body))
    User.returns().handle((_, { user }) => { expectTypeOf(user).toEqualTypeOf<{ name: string }>(); return Ok(1) })
  })

  it('type bodies and answers with decoded values', () => {
    Public.body(Item).returns({ 200: Item }).handle((_, { body }) => {
      expectTypeOf(body.at).toEqualTypeOf<Date>()
      return Ok(body)
    })
    // @ts-expect-error handlers return a Date, not its text
    Public.returns({ 200: Item }).handle(() => Ok({ id: 1, at: '2026-01-01' }))
  })

  it('refuse refine() that adds nothing', () => {
    const checked = Public.refine(() => ({}))
    // @ts-expect-error check() is meant for this
    checked.returns()
  })

  it('refuse a Result written by hand, which would not stop the action', () => {
    // @ts-expect-error use Forbidden() or reply()
    Public.check(() => ({ status: 403, body: 'no', headers: [] }))
  })
})

describe('policies', () => {
  const isNamed = policy('named', ({ user }: { user: { name: string } }) => user.name !== '')
  const isOwner = policy('owner', ({ user, item }: { user: { name: string }; item: Row }) => item.owner === user.name)

  it('need their data to be loaded first', () => {
    // @ts-expect-error nobody signed in
    Public.require(isNamed)
    // @ts-expect-error no item was loaded
    User.require(isOwner)
    User.refine(({ id }: { id: number }, { services }) => {
      const item = services.find(id)
      return item ? { item } : NotFound({ message: 'none' })
    }).require(isOwner).returns({ 204: empty, 404: Message }).handle(() => NoContent())
  })
})

describe('returns', () => {
  it('cannot be skipped', () => {
    // @ts-expect-error handle() exists only after returns()
    Public.handle(() => Ok(1))
  })

  it('accepts only declared statuses and bodies', () => {
    // @ts-expect-error 404 is not declared
    Public.returns({ 200: Item }).handle(() => NotFound({ message: '' }))
    // @ts-expect-error the body does not fit
    Public.returns({ 200: Message }).handle(() => Ok({ text: '' }))
    // @ts-expect-error the default declares only 200
    Public.returns().handle(() => Created(1))
    // @ts-expect-error no content was declared
    Public.returns({ 204: empty }).handle(() => Ok(1))
    Public.returns({ 201: json }).handle(() => Created({ anything: true }))
  })

  it('must declare what earlier steps answer', () => {
    const guarded = Public.check((_, { services }) => services.find(1) ? undefined : Forbidden({ message: 'no' }))

    // @ts-expect-error 403 is not declared
    guarded.returns({ 200: json }).handle(() => Ok(1))
    guarded.returns({ 200: json, 403: Message }).handle(() => Ok(1))
  })
})

describe('schema libraries', () => {
  it('cannot be mixed', () => {
    // @ts-expect-error a TypeBox schema for Standard Schema actions
    standardActions<{}>().Public.returns({ 200: Item })
    // @ts-expect-error a Zod schema for TypeBox actions
    Public.body(z.string())
  })
})

describe('extension points', () => {
  it('type the handler', () => {
    const lines = null as unknown as BodyReader<readonly string[]>
    const bytes = null as unknown as ReplyWriter<Uint8Array>

    Public.body(lines).returns({ 200: bytes }).handle((_, { body }) => {
      expectTypeOf(body).toEqualTypeOf<readonly string[]>()
      return Ok(new Uint8Array())
    })
    // @ts-expect-error the writer takes bytes
    Public.returns({ 200: bytes }).handle(() => Ok('text'))
  })
})

describe('app', () => {
  const routes = { items: { show: GET('/items/:id', { id: int }), add: POST('/items'), remove: DELETE('/items/:id', { id: int }) } }
  const show = Public.returns().handle(({ id }: { id: number }) => Ok(id))
  const plain = Public.returns().handle(() => Ok(1))
  const services = (): Services => ({ find: () => undefined })

  it('accepts modules and functions that load them', () => {
    app({ routes, controllers: { items: { show, add: plain, remove: show } }, services })
    app({ routes, controllers: { items: async () => ({ show, add: plain, remove: show, helper: 1 }) }, services })
  })

  it('refuses what does not match', () => {
    // @ts-expect-error an action is missing
    app({ routes, controllers: { items: { show, add: plain } }, services })
    // @ts-expect-error a controller is missing
    app({ routes, controllers: {}, services })
    // @ts-expect-error the route has no id
    app({ routes, controllers: { items: { show, add: show, remove: show } }, services })
    const wantsText = Public.returns().handle(({ id }: { id: string }) => Ok(id))
    // @ts-expect-error the route gives a number
    app({ routes, controllers: { items: { show: wantsText, add: plain, remove: show } }, services })
    // @ts-expect-error a service is missing
    app({ routes, controllers: { items: { show, add: plain, remove: show } }, services: () => ({}) })
  })
})
