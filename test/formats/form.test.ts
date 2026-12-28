import { describe, expect, it } from 'vitest'
import { Created, POST, createApp, int, json, str } from 'ruzo'
import type { BodyReader } from 'ruzo'
import { file, files, form, optional } from 'ruzo/formats'
import type { FileOptions, FilesOptions } from 'ruzo/formats'
import { openapi } from 'ruzo/openapi'
import { createActions } from 'ruzo/standard-schema'

const { Public } = createActions<{}>()

/** Files are answered as "name:size". */
const show = (body: unknown): unknown => JSON.parse(JSON.stringify(body, (_key, value: unknown) =>
  value instanceof File ? `${value.name}:${value.size}` : value))

function create(reader: BodyReader<unknown>) {
  const app = createApp({
    routes: { a: { send: POST('/') } },
    controllers: { a: { send: Public.body(reader).returns({ 201: json }).handle(({ body }) => Created(show(body))) } },
    services: () => ({}),
    maxBodyBytes: 100,
  })
  const send = async (body: FormData | URLSearchParams | string, contentType?: string) => {
    const response = await app.fetch(new Request('http://test/', { method: 'POST', body, ...(contentType ? { headers: { 'content-type': contentType } } : {}) }))
    const answer = await response.json() as { errors?: unknown }
    return [response.status, answer.errors ?? answer]
  }
  return { app, send }
}

function data(...entries: [string, string | File][]): FormData {
  const body = new FormData()
  for (const [name, value] of entries) body.append(name, value)
  return body
}
const png = (size: number, name = 'p.png') => new File(['x'.repeat(size)], name, { type: 'image/png' })

describe('a form of text', () => {
  const { send } = create(form({ title: str, count: int, note: optional(str), size: optional(int) }))

  it('converts its fields and leaves out blank and undeclared ones', async () => {
    expect(await send(new URLSearchParams('title=a+b&count=2&size=3&other=x'))).toEqual([201, { title: 'a b', count: 2, size: 3 }])
    expect(await send(new URLSearchParams('title=&count=2&note=&size='))).toEqual([201, { title: '', count: 2 }])
  })

  it('names every field that is wrong', async () => {
    expect(await send(new URLSearchParams('title=a&title=b&count=x&size=y'))).toEqual([422, [
      { message: 'Expected text', path: ['title'] },
      { message: 'Expected an integer', path: ['count'] },
      { message: 'Expected an integer', path: ['size'] },
    ]])
  })

  it('refuses another format, and keeps the limit of the app', async () => {
    expect(await send(data(['title', 'a']))).toEqual([415, [{ message: 'Expected the content type application/x-www-form-urlencoded' }]])
    expect(await send(new URLSearchParams({ title: 'x'.repeat(200) }))).toMatchObject([413, {}])
  })
})

describe('a form with files', () => {
  const { app, send } = create(form({
    title: str, photo: file({ maxBytes: 1000 }), cover: optional(file({ maxBytes: 1000 })), pages: files({ maxBytes: 500, maxCount: 2 }),
  }))

  it('gives files to the handler', async () => {
    expect(await send(data(['title', 'ü'], ['photo', png(1000)], ['pages', png(1, 'a')], ['pages', png(2, 'b')])))
      .toEqual([201, { title: 'ü', photo: 'p.png:1000', pages: ['a:1', 'b:2'] }])
  })

  it('takes an input without a chosen file as missing', async () => {
    const empty = png(0, '')
    expect(await send(data(['title', 'a'], ['photo', png(1)], ['cover', empty], ['pages', empty]))).toEqual([201, { title: 'a', photo: 'p.png:1', pages: [] }])
    expect(await send(data(['title', 'a'], ['photo', empty]))).toEqual([422, [{ message: 'Expected one file', path: ['photo'] }]])
  })

  it('understands the empty file that browsers send', async () => {
    const part = (name: string, value: string) => `--x\r\ncontent-disposition: form-data; name="${name}"${value}\r\n`
    const nothing = '; filename=""\r\ncontent-type: application/octet-stream\r\n\r\n'
    const body = `${part('title', '\r\n\r\na')}${part('photo', '; filename="p"\r\n\r\nabc')}${part('cover', nothing)}${part('pages', nothing)}--x--\r\n`

    expect(await send(body, 'multipart/form-data; boundary=x')).toEqual([201, { title: 'a', photo: 'p:3', pages: [] }])
  })

  it('names every field that is wrong', async () => {
    const pages: [string, File][] = [['pages', png(1)], ['pages', png(1)], ['pages', png(1)]]
    expect(await send(data(['title', png(1)], ['photo', png(1001)], ['cover', 'text'], ...pages))).toEqual([422, [
      { message: 'Expected text', path: ['title'] },
      { message: 'Expected at most 1000 bytes', path: ['photo'] },
      { message: 'Expected one file', path: ['cover'] },
      { message: 'Expected at most 2 files', path: ['pages'] },
    ]])
    expect(await send(data(['title', 'a'], ['photo', png(1)], ['photo', png(1)], ['pages', png(501)]))).toEqual([422, [
      { message: 'Expected one file', path: ['photo'] },
      { message: 'Expected files of at most 500 bytes', path: ['pages'] },
    ]])
  })

  it('derives the limit of the body from its files', async () => {
    const limit = 1000 + 1000 + 2 * 500 + 1024 * 1024
    expect(await send(data(['title', 'x'.repeat(limit)]))).toMatchObject([413, {}])
    expect(await send(data(['title', 'x'.repeat(limit - 2000)]))).toMatchObject([422, {}])
  })

  it('answers 422 for a body that is not a form', async () => {
    expect(await send('nonsense', 'multipart/form-data; boundary=x')).toEqual([422, [{ message: 'Expected a form as multipart/form-data' }]])
  })

  it('appears in OpenAPI', async () => {
    const binary = { type: 'string', format: 'binary' }
    expect(await openapi({ app, info: { title: 't', version: '1' } })).toMatchObject({
      paths: { '/': { post: { requestBody: { content: { 'multipart/form-data': { schema: {
        required: ['title', 'photo', 'pages'],
        properties: { title: { type: 'string' }, photo: binary, cover: binary, pages: { type: 'array', items: binary } },
      } } } } } } },
    })
  })
})

it('needs limits that are numbers', () => {
  expect(() => file({} as FileOptions)).toThrow('maxBytes must be a positive number')
  expect(() => file({ maxBytes: Number.NaN })).toThrow('maxBytes must be a positive number')
  expect(() => files({ maxBytes: 1 } as FilesOptions)).toThrow('maxCount must be a positive number')
})
