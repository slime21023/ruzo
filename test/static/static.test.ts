import { mkdir, mkdtemp, readdir, readlink, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { GET, Ok, createApp, json } from 'ruzo'
import type { App, Filter } from 'ruzo'
import { createActions } from 'ruzo/standard-schema'
import { staticFiles } from 'ruzo/static'

let root: string
let app: App

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'ruzo-static-'))
  await mkdir(join(root, 'public/sub'), { recursive: true })
  await writeFile(join(root, 'secret.txt'), 'secret')
  await writeFile(join(root, 'public/site.css'), 'a{}')
  await writeFile(join(root, 'public/sub/ü b.TXT'), 'text')
  await writeFile(join(root, 'public/data.unknown'), '<script>')
  await writeFile(join(root, 'public/big.bin'), 'x'.repeat(300_000))
  await writeFile(join(root, 'public/.env'), 'secret')
  await writeFile(join(root, 'public/taken'), 'file')
  await symlink(join(root, 'secret.txt'), join(root, 'public/out.txt'))
  await symlink(join(root, 'public/site.css'), join(root, 'public/in.css'))

  const { Public } = createActions<{}>()
  app = createApp({
    routes: { a: { taken: GET('/assets/taken') } },
    controllers: { a: { taken: Public.returns({ 200: json }).handle(() => Ok('action')) } },
    services: () => ({}),
    filters: [staticFiles({ at: '/assets', from: pathToFileURL(`${root}/public/`) })],
  })
})
afterAll(() => rm(root, { recursive: true, force: true }))

const send = (path: string, init?: RequestInit) => app.fetch(new Request(`http://test${path}`, init))

/** An app without routes, so every answer comes from the filter. */
function serveOnly(filter: Filter, onError: (error: unknown) => void = () => {}) {
  const own = createApp({ routes: {}, controllers: {}, services: () => ({}), filters: [filter], onError })
  return (path: string, init?: RequestInit) => own.fetch(new Request(`http://test${path}`, init))
}

describe('staticFiles', () => {
  it('serves files with their type', async () => {
    const css = await send('/assets/site.css')
    expect([css.status, css.headers.get('content-type'), css.headers.get('content-length'), await css.text()]).toEqual([200, 'text/css; charset=utf-8', '3', 'a{}'])

    const text = await send('/assets/sub/%C3%BC%20b.TXT?v=1')
    expect([text.headers.get('content-type'), await text.text()]).toEqual(['text/plain; charset=utf-8', 'text'])

    const unknown = await send('/assets/data.unknown')
    expect([unknown.headers.get('content-type'), unknown.headers.get('x-content-type-options')]).toEqual(['application/octet-stream', 'nosniff'])
    expect(await (await send('/assets/in.css')).text()).toBe('a{}')
    expect((await (await send('/assets/big.bin')).text()).length).toBe(300_000)
  })

  it('answers HEAD without content', async () => {
    const response = await send('/assets/site.css', { method: 'HEAD' })
    expect([response.status, response.body, response.headers.get('content-type')]).toEqual([200, null, 'text/css; charset=utf-8'])
  })

  it('answers 304 until the file changes', async () => {
    const path = join(root, 'public/changing.txt')
    await writeFile(path, 'one')
    const etag = (await send('/assets/changing.txt')).headers.get('etag') ?? ''
    const again = await send('/assets/changing.txt', { headers: { 'if-none-match': `"x", ${etag}` } })
    expect([again.status, again.headers.get('etag'), again.headers.get('cache-control')]).toEqual([304, etag, 'no-cache'])

    await writeFile(path, 'two')
    await utimes(path, 1, 1)
    expect((await send('/assets/changing.txt', { headers: { 'if-none-match': etag } })).status).toBe(200)
  })

  it.each([
    '/assets/missing.css', '/assets', '/assets/', '/assets/sub', '/assets/sub/', '/assets/.env', '/assets/out.txt', '/site.css', '/assetsX/site.css',
    '/assets/%2e%2e/secret.txt', '/assets/..%2fsecret.txt', '/assets/..%5csecret.txt', '/assets/%2e%2e%2fsecret.txt', '/assets/sub%2f..%2fsite.css',
    '/assets//site.css', '/assets/site.css%00', '/assets/site.css/x', '/assets/C:%5Csecret.txt', `/assets/${'x'.repeat(300)}`,
  ])('answers 404 for %s', async (path) => {
    expect((await send(path)).status).toBe(404)
  })

  it('answers 304 to any version when asked with *', async () => {
    expect((await send('/assets/site.css', { headers: { 'if-none-match': '*' } })).status).toBe(304)
  })

  it('uses another cache-control, also for 304', async () => {
    const own = serveOnly(staticFiles({ at: '/assets', from: pathToFileURL(`${root}/public/`), cacheControl: 'max-age=60' }))
    const found = await own('/assets/site.css')
    const known = await own('/assets/site.css', { headers: { 'if-none-match': '*' } })
    await found.body?.cancel()

    expect([found, known].map(({ status, headers }) => [status, headers.get('cache-control')])).toEqual([[200, 'max-age=60'], [304, 'max-age=60']])
  })

  it('reports a file that exists but cannot be opened, rather than hiding it as a 404', async () => {
    await symlink(join(root, 'public/loop'), join(root, 'public/loop')) // Fails for every user, unlike missing permissions.
    const onError = vi.fn<(error: unknown) => void>()

    expect((await serveOnly(staticFiles({ at: '/assets', from: pathToFileURL(`${root}/public/`) }), onError)('/assets/loop')).status).toBe(500)
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'ELOOP' }), expect.anything())
  })

  // Only Linux lists the open files of a process.
  it.runIf(process.platform === 'linux')('closes every file, whatever the answer', async () => {
    const openFiles = async () => {
      const targets = await Promise.all((await readdir('/proc/self/fd')).map((fd) => readlink(`/proc/self/fd/${fd}`).catch(() => '')))
      return targets.filter((target) => target.startsWith(join(root, 'public')))
    }
    const reading = await send('/assets/big.bin')
    await expect.poll(openFiles).toHaveLength(1)
    await reading.body?.cancel()
    await (await send('/assets/big.bin')).text()
    await send('/assets/big.bin', { method: 'HEAD' })
    await send('/assets/big.bin', { headers: { 'if-none-match': '*' } })
    await send('/assets/sub')

    await expect.poll(openFiles).toEqual([])
  })

  it('answers only reads, and lets routes go first', async () => {
    expect((await send('/assets/site.css', { method: 'POST' })).status).toBe(404)
    expect(await (await send('/assets/taken')).json()).toBe('action')
  })

  it('refuses a wrong path or folder when it is created', () => {
    const from = pathToFileURL(`${root}/public/`)
    for (const at of ['assets', '/assets/', '/', '']) expect(() => staticFiles({ at, from })).toThrow('expects a path such as /assets')
    expect(() => staticFiles({ at: '/assets', from: pathToFileURL(`${root}/missing/`) })).toThrow('cannot read the folder')
  })
})
