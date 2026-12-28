import { expect, it } from 'vitest'
import { z } from 'zod'
import { Ok, POST, createApp, json } from 'ruzo'
import { createActions } from 'ruzo/standard-schema'

const { Public } = createActions<{}>()

it('uses the input side for bodies and applies transforms', async () => {
  const action = Public.body(z.object({ at: z.string().transform((text) => new Date(text)) })).returns({ 200: json }).handle(({ body }) => Ok(body.at.getTime()))
  const request = new Request('http://test/', { method: 'POST', body: '{"at":"1970-01-01T00:00:01Z"}', headers: { 'content-type': 'application/json' } })

  expect(await action.run({}, { request, services: {} })).toMatchObject({ body: 1000 })
})

it('accepts asynchronous schemas', async () => {
  const schema = z.string().refine(async (text) => text !== 'taken', 'Taken')
  const writer = Public.returns({ 200: schema }).handle(() => Ok('x')).returns[200]

  expect(await writer?.write('free')).toEqual({ value: '"free"' })
  expect(await writer?.write('taken')).toEqual({ issues: [{ message: 'Taken', path: [] }] })
})

const plain = { '~standard': { validate: (value: unknown) => ({ value }) } }

it('serves requests with a library that has no JSON Schema', async () => {
  const echo = Public.body(plain).returns({ 200: plain }).handle(({ body }) => Ok(body))
  const app = createApp({ routes: { a: { echo: POST('/') } }, controllers: { a: { echo } }, services: () => ({}) })
  const response = await app.fetch(new Request('http://test/', { method: 'POST', body: '[1]', headers: { 'content-type': 'application/json' } }))

  expect([response.status, await response.json()]).toEqual([200, [1]])
})

it('explains why a library without JSON Schema cannot be used for OpenAPI', () => {
  const writer = Public.returns({ 200: plain }).handle(() => Ok('x')).returns[200]

  expect(() => writer?.describe()?.schema).toThrow(/JSON Schema/)
})
