import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import Type from 'typebox'
import type { TSchema } from 'typebox'
import { Clean, Clone } from 'typebox/value'
import { json } from 'ruzo'
import { createActions } from 'ruzo/typebox'

const { Public } = createActions<{}>()
const Instant = Type.Codec(Type.String({ format: 'date-time' }))
  .Decode((text) => new Date(text))
  .Encode((date) => date.toISOString())

const Item = Type.Object({ at: Instant })

async function read(schema: TSchema, wire: unknown) {
  const reader = Public.body(schema).returns({ 200: json }).handle(() => undefined as never).body
  return reader?.read(new Request('http://test/', { method: 'POST', body: JSON.stringify(wire) }))
}
async function write(schema: TSchema, value: unknown): Promise<unknown> {
  const written = await Public.returns({ 200: schema }).handle(() => undefined as never).returns[200]?.write(value)
  return written?.issues ? 'refused' : JSON.parse(String(written?.value))
}

describe('codecs', () => {
  const Event = Type.Object({ at: Instant, more: Type.Array(Type.Object({ at: Type.Optional(Instant) })) })
  const wire = { at: '2026-01-01T00:00:00.000Z', more: [{ at: '2026-01-02T00:00:00.000Z' }, {}] }
  const value = { at: new Date(wire.at), more: [{ at: new Date('2026-01-02T00:00:00.000Z') }, {}] }

  it('decode bodies and encode answers, also when nested', async () => {
    expect(await read(Event, wire)).toEqual({ value })
    expect(await write(Event, value)).toEqual(wire)
  })

  it('check the wire format before decoding', async () => {
    expect(await read(Event, { ...wire, at: 'tomorrow' })).toMatchObject({ issues: [{ path: ['at'] }] })
  })

  it('also work on whole objects and inside unions', async () => {
    const Point = Type.Codec(Type.Object({ x: Type.Number(), y: Type.Number() }))
      .Decode(({ x, y }) => [x, y] as const)
      .Encode(([x, y]) => ({ x, y }))

    expect(await read(Point, { x: 1, y: 2, z: 3 })).toEqual({ value: [1, 2] })
    expect(await write(Type.Object({ p: Point }), { p: [1, 2] })).toEqual({ p: { x: 1, y: 2 } })
    expect(await write(Type.Union([Instant, Type.Null()]), new Date(0))).toBe('1970-01-01T00:00:00.000Z')
    expect(await write(Type.Union([Instant, Type.Null()]), null)).toBe(null)
    expect(await read(Type.Union([Instant, Type.Null()]), null)).toEqual({ value: null })
    expect(await write(Type.Object({ list: Type.Array(Type.Union([Type.Null(), Item])) }), { list: [null, { at: new Date(0), secret: 1 }] }))
      .toEqual({ list: [null, { at: '1970-01-01T00:00:00.000Z' }] })
  })
})

describe('undeclared fields', () => {
  it('are removed at every level', async () => {
    const schema = Type.Object({ a: Type.Number(), b: Type.Array(Type.Object({ c: Type.Number() })) })

    expect(await write(schema, { a: 1, secret: 1, b: [{ c: 2, secret: 1 }] })).toEqual({ a: 1, b: [{ c: 2 }] })
  })

  const Inner = Type.Object({ a: Type.Number() })
  const Coded = Type.Codec(Inner).Decode((value) => value).Encode((value) => value)
  const dirty = { a: 1, secret: 1 }

  it.each<[string, TSchema, unknown, unknown]>([
    ['a union', Type.Union([Inner, Type.Null()]), dirty, { a: 1 }],
    ['a list of unions', Type.Array(Type.Union([Inner, Type.Null()])), [dirty, null], [{ a: 1 }, null]],
    ['an intersection', Type.Intersect([Inner, Type.Object({ b: Type.Number() })]), { ...dirty, b: 2 }, { a: 1, b: 2 }],
    ['a record', Type.Record(Type.String(), Inner), { x: dirty }, { x: { a: 1 } }],
    ['a codec', Coded, dirty, { a: 1 }],
    ['a union with a codec', Type.Union([Coded, Type.Null()]), dirty, { a: 1 }],
  ])('are removed inside %s, also when nested', async (_name, schema, value, clean) => {
    expect(await write(schema, value)).toEqual(clean)
    expect(await write(Type.Object({ id: Type.Integer(), nested: schema }), { id: 1, nested: value })).toEqual({ id: 1, nested: clean })
  })

  it('are refused when the schema forbids them', async () => {
    const strict = Type.Object({ a: Type.Number() }, { additionalProperties: false })

    expect(await write(strict, { a: 1, secret: 1 })).toBe('refused')
    expect(await write(Type.Object({ list: Type.Array(strict) }), { list: [{ a: 1, secret: 1 }] })).toBe('refused')
    expect(await read(strict, { a: 1, extra: 1 })).toHaveProperty('issues')
  })
})

describe('checking', () => {
  it('never converts, with or without a codec in the schema', async () => {
    expect(await read(Type.Object({ n: Type.Number() }), { n: '5' })).toMatchObject({ issues: [{ path: ['n'] }] })
    expect(await read(Type.Object({ n: Type.Number(), at: Instant }), { n: '5', at: new Date(0) })).toMatchObject({ issues: [{ path: ['n'] }] })
  })

  it('leaves the handler\'s own object unchanged', async () => {
    const row = { a: 1, secret: 1 }
    await write(Type.Object({ a: Type.Number() }), row)

    expect(row).toEqual({ a: 1, secret: 1 })
  })

  it('treats an optional undefined as absent and refuses a missing field', async () => {
    const schema = Type.Object({ a: Type.Number(), b: Type.Optional(Type.String()) })

    expect(await write(schema, { a: 1, b: undefined })).toEqual({ a: 1 })
    expect(await write(schema, { b: 'x' })).toBe('refused')
    expect(await write(schema, null)).toBe('refused')
  })
})

it('gives the same answers as TypeBox itself', async () => {
  const schema = Type.Object({
    id: Type.Integer(),
    tags: Type.Optional(Type.Array(Type.String())),
    owner: Type.Object({ name: Type.String() }),
    either: Type.Union([Type.Object({ a: Type.Number() }), Type.Null()]),
    scores: Type.Record(Type.String(), Type.Number()),
  })
  const extra = fc.dictionary(fc.string({ minLength: 1 }).map((key) => `x-${key}`), fc.integer(), { maxKeys: 3 })
  const row = fc.record({
    id: fc.integer(),
    tags: fc.array(fc.string(), { maxLength: 3 }),
    owner: fc.tuple(extra, fc.string()).map(([rest, name]) => ({ ...rest, name })),
    either: fc.oneof(fc.constant(null), fc.tuple(extra, fc.integer()).map(([rest, a]) => ({ ...rest, a }))),
    scores: fc.dictionary(fc.string(), fc.integer(), { maxKeys: 3, noNullPrototype: true }),
  }, { requiredKeys: ['id', 'owner', 'either', 'scores'], noNullPrototype: true })

  await fc.assert(fc.asyncProperty(row, extra, async (declared, rest) => {
    const value = { ...rest, ...declared }
    expect(await write(schema, value)).toEqual(JSON.parse(JSON.stringify(Clean(schema, Clone(value)))))
  }), { seed: 20261228, numRuns: 200 })
})
