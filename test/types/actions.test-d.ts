import { describe, expectTypeOf, it } from 'vitest'
import Type from 'typebox'
import { z } from 'zod'
import { Created, DELETE, Forbidden, GET, NoContent, NotFound, Ok, POST, createApp, empty, int, json, policy, str } from 'ruzo'
import type { BodyReader, ReplyWriter } from 'ruzo'
import { createActions as createStandardActions, events as standardEvents } from 'ruzo/standard-schema'
import { attempt, file, files, form, optional, stream } from 'ruzo/formats'
import { createActions, events } from 'ruzo/typebox'
import { SeeOther, html, page } from 'ruzo/web'

interface Services { find(id: number): Row | undefined }
interface Row { id: number; owner: string; at: Date }
const { Public, authenticated } = createActions<Services>()
const User = authenticated({ name: 'user', verify: () => ({ name: 'ann' }) })
const Instant = Type.Codec(Type.String()).Decode((text) => new Date(text)).Encode((date) => date.toISOString())
const Item = Type.Object({ id: Type.Integer(), at: Instant })
const Message = Type.Object({ message: Type.String() })

describe('routes', () => {
  it('infer parameters from the pattern and the types given', () => {
    const show = GET('/items/:id/:name', { params: { id: int }, query: { page: int } })

    expectTypeOf(show).parameter(0).toEqualTypeOf<{ id: number; name: string; page?: number }>()
    // @ts-expect-error the id is a number
    show({ id: '1', name: 'x' })
    // @ts-expect-error path parameters are required
    show()
    GET('/items', { query: { page: int } })()
  })
})

describe('route options', () => {
  it('refuse names that would silently mean something else', () => {
    // @ts-expect-error a misspelt path parameter
    GET('/items/:id', { params: { idd: int } })
    // @ts-expect-error one correct name does not excuse a wrong one
    GET('/items/:id', { params: { id: int, page: int } })
    // @ts-expect-error the path already has this name
    GET('/items/:id', { query: { id: int } })
    // @ts-expect-error parameters belong in params or query
    GET('/items/:id', { id: int })
  })
})

describe('params()', () => {
  it('types the context of every later step, and adds up', () => {
    const base = Public.params<{ id: number }>()

    base.params<{ page?: number }>().returns({ 200: json }).handle(({ params }) => {
      expectTypeOf(params).toEqualTypeOf<{ id: number; page?: number }>()
      return Ok(1)
    })
    // @ts-expect-error the parameters were not stated
    Public.returns({ 200: json }).handle(({ params }) => Ok(params.id))
  })
})

describe('steps', () => {
  it('make values available to later steps only', () => {
    // @ts-expect-error nobody signed in
    Public.returns({ 200: json }).handle(({ user }) => Ok(user))
    // @ts-expect-error the body was not declared
    Public.returns({ 200: json }).handle(({ body }) => Ok(body))
    User.returns({ 200: json }).handle(({ user }) => { expectTypeOf(user).toEqualTypeOf<{ name: string }>(); return Ok(1) })
  })

  it('type bodies and answers with decoded values', () => {
    Public.body(Item).returns({ 200: Item }).handle(({ body }) => {
      expectTypeOf(body.at).toEqualTypeOf<Date>()
      return Ok(body)
    })
    // @ts-expect-error handlers return a Date, not its text
    Public.returns({ 200: Item }).handle(() => Ok({ id: 1, at: '2026-01-01' }))
  })

  it('refuse load() that adds nothing', () => {
    const checked = Public.load(() => ({}))
    // @ts-expect-error check() is meant for this
    checked.returns({ 200: json })
  })

  it('refuse a load() that would replace what the context has', () => {
    const loaded = Public.load(() => ({ item: 1 }))

    // @ts-expect-error services are taken
    Public.load(() => ({ services: 1 })).returns({ 200: json })
    // @ts-expect-error item was loaded before
    loaded.load(() => ({ item: 2 })).returns({ 200: json })
    // @ts-expect-error body() adds this name
    Public.load(() => ({ body: 1 })).returns({ 200: json })
    loaded.load(() => ({ other: 2 })).returns({ 200: json })
  })

  it('refuse a verify() that answers yes or no', () => {
    // @ts-expect-error false would count as a user
    authenticated({ name: 'user', verify: () => false })
    // @ts-expect-error neither would an id say more than an object
    authenticated({ name: 'user', verify: () => 'ann' })
  })

  it('refuse a Result written by hand, which would not stop the action', () => {
    // @ts-expect-error use Forbidden() or reply()
    Public.check(() => ({ status: 403, body: 'no', headers: {} }))
  })
})

describe('policies', () => {
  const isNamed = policy('named', ({ user }: { user: { name: string } }) => user.name !== '')
  const isOwner = policy('owner', ({ user, item }: { user: { name: string }; item: Row }) => item.owner === user.name)

  it('need their data to be loaded first', () => {
    // @ts-expect-error nobody signed in
    Public.authorize(isNamed)
    // @ts-expect-error no item was loaded
    User.authorize(isOwner)
    User.params<{ id: number }>().load(({ params, services }) => {
      const item = services.find(params.id)
      return item ? { item } : NotFound({ message: 'none' })
    }).authorize(isOwner).returns({ 204: empty, 404: Message }).handle(() => NoContent())
  })
})

describe('returns', () => {
  it('cannot be skipped or left empty', () => {
    // @ts-expect-error json must be written out
    Public.returns()
    // @ts-expect-error handle() exists only after returns()
    Public.handle(() => Ok(1))
  })

  it('accepts only declared statuses and bodies', () => {
    // @ts-expect-error 404 is not declared
    Public.returns({ 200: Item }).handle(() => NotFound({ message: '' }))
    // @ts-expect-error the body does not fit
    Public.returns({ 200: Message }).handle(() => Ok({ text: '' }))
    // @ts-expect-error 201 is not declared
    Public.returns({ 200: json }).handle(() => Created(1))
    // @ts-expect-error no content was declared
    Public.returns({ 204: empty }).handle(() => Ok(1))
    Public.returns({ 201: json }).handle(() => Created({ anything: true }))
    // @ts-expect-error 204 never has content
    Public.returns({ 204: json })
    // @ts-expect-error nor with a schema
    Public.returns({ 204: Message })
  })

  it('must declare what earlier steps answer', () => {
    const guarded = Public.check(({ services }) => services.find(1) ? undefined : Forbidden({ message: 'no' }))

    // @ts-expect-error 403 is not declared
    guarded.returns({ 200: json }).handle(() => Ok(1))
    expectTypeOf(guarded.returns({ 200: json }))
      .toEqualTypeOf<'returns() must also declare what an earlier step answers with status 403'>()
    guarded.returns({ 200: json, 403: Message }).handle(() => Ok(1))

    const loaded = Public.load(async ({ services }) => {
      const item = services.find(1)
      return item ? { item } : NotFound({ message: 'none' })
    })
    expectTypeOf(loaded.returns({ 200: json }))
      .toEqualTypeOf<'returns() must also declare what an earlier step answers with status 404'>()
    loaded.returns({ 200: json, 404: Message }).handle(({ item }) => Ok(item.id))
  })

  it('accepts only declared answers from asynchronous handlers and checks too', () => {
    Public.returns({ 200: Message }).handle(async () => Ok({ message: '' }))
    // @ts-expect-error the body does not fit
    Public.returns({ 200: Message }).handle(async () => Ok({ text: '' }))
    // @ts-expect-error 404 is not declared
    Public.returns({ 200: Message }).handle(async () => NotFound({ message: '' }))

    const guarded = Public.check(async ({ services }) => services.find(1) ? undefined : Forbidden({ message: 'no' }))
    expectTypeOf(guarded.returns({ 200: json }))
      .toEqualTypeOf<'returns() must also declare what an earlier step answers with status 403'>()
  })
})

describe('schema libraries', () => {
  it('cannot be mixed', () => {
    // @ts-expect-error a TypeBox schema for Standard Schema actions
    createStandardActions<{}>().Public.returns({ 200: Item })
    // @ts-expect-error a Zod schema for TypeBox actions
    Public.body(z.string())
  })
})

describe('extension points', () => {
  it('type the handler', () => {
    const lines = null as unknown as BodyReader<readonly string[]>
    const bytes = null as unknown as ReplyWriter<Uint8Array>

    Public.body(lines).returns({ 200: bytes }).handle(({ body }) => {
      expectTypeOf(body).toEqualTypeOf<readonly string[]>()
      return Ok(new Uint8Array())
    })
    // @ts-expect-error the writer takes bytes
    Public.returns({ 200: bytes }).handle(() => Ok('text'))
  })
})

describe('createApp', () => {
  const routes = { items: { show: GET('/items/:id', { params: { id: int } }), add: POST('/items'), remove: DELETE('/items/:id', { params: { id: int } }) } }
  const show = Public.params<{ id: number }>().returns({ 200: json }).handle(({ params }) => Ok(params.id))
  const plain = Public.returns({ 200: json }).handle(() => Ok(1))
  const services = (): Services => ({ find: () => undefined })

  it('accepts modules and functions that load them', () => {
    createApp({ routes, controllers: { items: { show, add: plain, remove: show } }, services })
    createApp({ routes, controllers: { items: async () => ({ show, add: plain, remove: show, helper: 1 }) }, services })
  })

  it('refuses a misspelt optional parameter, which would always be undefined', () => {
    const paged = { items: { show: GET('/items/:id', { params: { id: int }, query: { page: int } }) } }
    const right = Public.params<{ id: number; page?: number }>().returns({ 200: json }).handle(() => Ok(1))
    const wrong = Public.params<{ id: number; pgae?: number }>().returns({ 200: json }).handle(() => Ok(1))

    createApp({ routes: paged, controllers: { items: { show: right } }, services })
    createApp({ routes: paged, controllers: { items: { show: plain } }, services })
    // @ts-expect-error the route has no pgae
    createApp({ routes: paged, controllers: { items: { show: wrong } }, services })
    // @ts-expect-error also when loaded on first use
    createApp({ routes: paged, controllers: { items: async () => ({ show: wrong }) }, services })
  })

  it('refuses what does not match', () => {
    // @ts-expect-error an action is missing
    createApp({ routes, controllers: { items: { show, add: plain } }, services })
    // @ts-expect-error a controller is missing
    createApp({ routes, controllers: {}, services })
    // @ts-expect-error the route has no id
    createApp({ routes, controllers: { items: { show, add: show, remove: show } }, services })
    const wantsText = Public.params<{ id: string }>().returns({ 200: json }).handle(({ params }) => Ok(params.id))
    // @ts-expect-error the route gives a number
    createApp({ routes, controllers: { items: { show: wantsText, add: plain, remove: show } }, services })
    // @ts-expect-error a service is missing
    createApp({ routes, controllers: { items: { show, add: plain, remove: show } }, services: () => ({}) })
  })
})

describe('streams', () => {
  it('take text and bytes', () => {
    const answer = Public.returns({ 200: stream('text/csv') })
    answer.handle(() => Ok((async function* () { yield 'a'; yield new Uint8Array() })()))
    answer.handle(() => Ok(new Blob([]).stream()))
    // @ts-expect-error numbers are not content
    answer.handle(() => Ok((async function* () { yield 1 })()))
    // @ts-expect-error text is not a stream
    answer.handle(() => Ok('a'))
  })

  it('give the handler a stream', () => {
    Public.body(stream('video/mp4')).returns({ 200: json }).handle(({ body }) => {
      expectTypeOf(body).toEqualTypeOf<ReadableStream<Uint8Array>>()
      return Ok(1)
    })
  })

  it('check the data of events, with codecs applied', () => {
    const answer = Public.returns({ 200: events(Item) })
    answer.handle(() => Ok((async function* () { yield { data: { id: 1, at: new Date() }, event: 'added', id: '1' } })()))
    // @ts-expect-error the date is missing
    answer.handle(() => Ok((async function* () { yield { data: { id: 1 } } })()))
    // @ts-expect-error events wrap their data
    answer.handle(() => Ok((async function* () { yield { id: 1, at: new Date() } })()))

    Public.returns({ 200: standardEvents(z.number()) }).handle(() => Ok((async function* () { yield { data: 1 } })()))
    // @ts-expect-error a schema of another library
    events(z.number())
  })
})

describe('forms', () => {
  it('type each field, and make optional ones optional', () => {
    const fields = form({ title: str, count: optional(int), photo: file({ maxBytes: 1 }), cover: optional(file({ maxBytes: 1 })), pages: files({ maxBytes: 1, maxCount: 2 }) })
    Public.body(fields).returns({ 200: json }).handle(({ body }) => {
      expectTypeOf(body).toEqualTypeOf<{
        readonly title: string; readonly count?: number; readonly photo: File; readonly cover?: File; readonly pages: readonly File[]
      }>()
      return Ok(1)
    })
    // @ts-expect-error a file needs a limit
    file()
    // @ts-expect-error a schema is not a field
    form({ title: Type.String() })
  })
})

describe('pages', () => {
  it('take markup only', () => {
    Public.returns({ 200: page }).handle(() => Ok(html`<p>${'a'}${1}${undefined}${[html`b`]}</p>`))
    // @ts-expect-error plain text could be anything
    Public.returns({ 200: page }).handle(() => Ok('<p>'))
    // @ts-expect-error an object has no text
    void html`${{ a: 1 }}`
    // @ts-expect-error a forgotten await
    void html`${Promise.resolve('a')}`
  })

  it('must look at whether a form is right before using it', () => {
    Public.body(attempt(form({ name: str, count: optional(int) }))).returns({ 303: empty, 422: page }).handle(({ body }) => {
      // @ts-expect-error the form may be wrong
      void body.value
      if (body.ok) {
        expectTypeOf(body.value).toEqualTypeOf<{ readonly name: string; readonly count?: number }>()
        return SeeOther(GET('/')())
      }
      expectTypeOf(body.texts).toEqualTypeOf<{ readonly name: string; readonly count: string }>()
      return { ...Ok(html`${body.errors.name}`), status: 422 } as const
    })
  })
})
