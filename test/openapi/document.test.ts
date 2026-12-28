import { describe, expect, it } from 'vitest'
import Type from 'typebox'
import type { TSchema } from 'typebox'
import { DELETE, GET, NoContent, Ok, POST, createApp, empty, int, json, policy } from 'ruzo'
import { openapi } from 'ruzo/openapi'
import { createActions } from 'ruzo/typebox'

const { Public, authenticated } = createActions<{}>()
const User = authenticated({ name: 'user', verify: () => ({}) })
const info = { title: 't', version: '1' }
const security = { user: { type: 'http', scheme: 'bearer' } }

function appReturning(...schemas: TSchema[]) {
  const routes = { a: Object.fromEntries(schemas.map((_, i) => [`s${i}`, GET(`/s${i}`)])) }
  const a = Object.fromEntries(schemas.map((schema, i) => [`s${i}`, Public.returns({ 200: schema }).handle(() => undefined as never)]))
  return createApp({ routes, controllers: { a }, services: () => { throw new Error('services must not be created') } })
}

describe('operations', () => {
  const routes = { items: { show: GET('/items/:id', { params: { id: int }, query: { page: int } }), add: POST('/items'), remove: DELETE('/items/:id') } }
  const items = {
    show: Public.doc({ summary: 'Show', deprecated: true }).returns({ 200: json }).handle(() => Ok(1)),
    add: User.body(Type.Object({ a: Type.Number() })).returns({ 201: json, 403: json }).handle(() => undefined as never),
    remove: User.authorize(policy('p', () => true)).returns({ 204: empty }).handle(() => NoContent()),
  }
  const document = openapi({ app: createApp({ routes, controllers: { items }, services: () => ({}) }), info, security })

  it('describe names, parameters and words', async () => {
    expect(await document).toMatchObject({
      paths: {
        '/items/{id}': {
          get: {
            operationId: 'items.show', tags: ['items'], summary: 'Show', deprecated: true,
            parameters: [
              { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
              { name: 'page', in: 'query', schema: { type: 'integer' } },
            ],
          },
        },
      },
    })
  })

  it('list the statuses the framework answers with', async () => {
    const { paths } = await document as { paths: Record<string, Record<string, { responses: object }>> }
    const statuses = (path: string, method: string) => Object.keys(paths[path]?.[method]?.responses ?? {})

    expect(statuses('/items/{id}', 'get')).toEqual(['200', '400'])
    expect(statuses('/items', 'post')).toEqual(['201', '401', '403', '413', '415', '422'])
    expect(statuses('/items/{id}', 'delete')).toEqual(['204', '400', '401', '403'])
  })

  it('include security only for the access names in use', async () => {
    expect(await document).toMatchObject({
      paths: { '/items': { post: { security: [{ user: [] }] } } },
      components: { securitySchemes: security },
    })
  })
})

describe('components', () => {
  const Item = Type.Object({ id: Type.Integer() }, { $id: 'Item' })

  it('hold each schema with an $id once', async () => {
    expect(await openapi({ app: appReturning(Item, Type.Array(Item)), info })).toMatchObject({
      paths: {
        '/s0': { get: { responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } } } } },
        '/s1': { get: { responses: { 200: { content: { 'application/json': { schema: { items: { $ref: '#/components/schemas/Item' } } } } } } } },
      },
      components: { schemas: { Item: { type: 'object', properties: { id: { type: 'integer' } } } } },
    })
  })

  it('do not mistake property names or data for keywords', async () => {
    const schema = Type.Object({ $id: Type.String(), $ref: Type.String() }, { default: { $id: 'x', $ref: 'y' } })

    expect(await openapi({ app: appReturning(schema), info })).toMatchObject({
      paths: { '/s0': { get: { responses: { 200: { content: { 'application/json': { schema: {
        properties: { $id: { type: 'string' }, $ref: { type: 'string' } },
        default: { $id: 'x', $ref: 'y' },
      } } } } } } } },
      components: { schemas: {} },
    })
  })
})

describe('mistakes', () => {
  it.each([
    ['two schemas share an $id', appReturning(Type.String({ $id: 'A' }), Type.Number({ $id: 'A' })), /\$id "A"/],
    ['an $id cannot be a component name', appReturning(Type.String({ $id: 'a/b' })), /"a\/b"/],
    ['a schema uses a reference', appReturning(Type.Ref('Item')), /not supported yet/],
  ])('fail when %s', async (_, server, message) => {
    await expect(openapi({ app: server, info })).rejects.toThrow(message)
  })

  it('fail when a security scheme is missing', async () => {
    const routes = { a: { me: GET('/me') } }
    const server = createApp({ routes, controllers: { a: { me: User.returns({ 200: json }).handle(() => Ok(1)) } }, services: () => ({}) })

    await expect(openapi({ app: server, info })).rejects.toThrow(/a\.me.*security\.user/)
  })
})
