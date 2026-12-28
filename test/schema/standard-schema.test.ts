import { expect, it } from 'vitest'
import { z } from 'zod'
import { Ok, json } from 'ruzo'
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

it('explains why a library without JSON Schema cannot be used for OpenAPI', () => {
  const plain = { '~standard': { validate: (value: unknown) => ({ value }) } }
  const writer = Public.returns({ 200: plain }).handle(() => Ok('x')).returns[200]

  expect(() => writer?.describe()).toThrow(/JSON Schema/)
})
