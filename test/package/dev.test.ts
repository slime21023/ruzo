import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { installExample } from './install-example.ts'

const CONTROLLER = 'controllers/projects.ts'
const cli = 'node_modules/ruzo/dist/cli/main.js'

/** A request with its headers under control. The page of `ruzo dev` stays open, so the body arrives through `text`. */
async function request(url: string, headers: Record<string, string> = {}) {
  const answer = await new Promise<IncomingMessage>((resolve, reject) => {
    get(url, { headers, agent: false }, resolve).on('error', reject)
  })
  let body = ''
  answer.setEncoding('utf8').on('data', (chunk: string) => { body += chunk })
  const ended = new Promise<void>((resolve) => answer.on('close', resolve))
  return { status: answer.statusCode, type: answer.headers['content-type'], ended, text: () => body, close: () => answer.destroy() }
}
type Answer = Awaited<ReturnType<typeof request>>
/** Asks again while the app is still starting, which can take over ten seconds on a busy machine. */
async function settled(url: string, headers?: Record<string, string>): Promise<Answer> {
  const answer = await request(url, headers)
  if (answer.status !== 503) return answer
  answer.close()
  return settled(url, headers)
}
async function readJson(url: string) {
  const answer = await settled(url)
  await answer.ended
  return { status: answer.status, type: answer.type, body: JSON.parse(answer.text()) }
}
const SLOW = { timeout: 50_000 }
const asBrowser = { accept: 'text/html,*/*;q=0.8' }

describe.each(['node', 'bun'])('ruzo dev on %s', (runtime) => {
  let project: string
  let dev: ChildProcess
  let url: string
  let log = ''
  const originals = new Map<string, string>()

  const read = (file: string): string => {
    const text = originals.get(file) ?? readFileSync(join(project, file), 'utf8')
    originals.set(file, text)
    return text
  }
  const write = (file: string, text: string): void => writeFileSync(join(project, file), text)
  /** Saves as many editors do: a new file takes the place of the old one. */
  const replace = (file: string, text: string): void => {
    write(`${file}~`, text)
    renameSync(join(project, `${file}~`), join(project, file))
  }
  const edit = (file: string, from: string, to: string, save = replace): void => {
    expect(read(file)).toContain(from)
    save(file, read(file).replace(from, to))
  }
  const reloads = (): number => log.split('↻').length - 1

  beforeAll(async () => {
    project = installExample()
    write('.env', '')
    dev = spawn(runtime, [cli, 'dev', '--port', '0'], { cwd: project, env: { ...process.env, SET_OUTSIDE: 'outside' }, stdio: ['ignore', 'pipe', 'pipe'] })
    dev.stdout?.setEncoding('utf8').on('data', (chunk: string) => { log += chunk })
    dev.stderr?.setEncoding('utf8').on('data', (chunk: string) => { log += chunk })
    try {
      await vi.waitUntil(() => log.includes('Ready'), { timeout: 90_000 }) // The first type check starts from nothing.
    } catch {
      throw new Error(`ruzo dev did not start. It printed:\n${log}`)
    }
    url = /http:\S+/.exec(log)?.[0] ?? ''
  }, 180_000)
  afterAll(async () => {
    const ended = new Promise((resolve) => dev.on('close', resolve))
    dev.kill()
    await ended
    rmSync(project, { recursive: true, force: true, maxRetries: 10 })
  })
  beforeEach(async () => {
    for (const [file, text] of originals) write(file, text)
    expect((await settled(`${url}/projects`)).status).toBe(200)
  }, 60_000)

  it('names the app, the runtime and the start-up file it skips', () => {
    expect(log).toContain('app.ts on http://localhost:')
    expect(log).toContain(runtime === 'bun' ? 'Bun' : 'Node.js')
    expect(log).toContain('main.ts')
  })

  it.each([['in place', write], ['by replacing the file', replace]] as const)('answers with the new code after every save %s', async (_, save) => {
    for (const name of ['first', 'second', 'third']) {
      edit(CONTROLLER, '=> Ok([...services.projects.list(params.page ?? 1)])', `=> Ok(services.projects.list(1).map((project) => ({ ...project, name: '${name}' })))`, save)
      expect((await readJson(`${url}/projects`)).body).toMatchObject([{ name }])
    }
  })

  it('shows a renamed action and reloads the page once it is fixed', async () => {
    edit(CONTROLLER, 'export const show', 'export const shwo')
    const page = await settled(`${url}/projects`, asBrowser)

    expect(page.status).toBe(500)
    await expect.poll(page.text).toContain('projects.show has no action for GET /projects/:id\nprojects.shwo is an action without a route')
    expect(page.text()).toContain('app.ts:9:18')
    expect(page.text()).not.toContain('<script>')
    write(CONTROLLER, read(CONTROLLER))
    await page.ended
    expect(page.text()).toContain('location.reload()')
  })

  it('refuses to run an app with a type error, and tells API clients where it is', async () => {
    edit(CONTROLLER, 'services.projects.find(params.id)', 'services.projects.find(params.nope)')
    const { status, type, body } = await readJson(`${url}/projects`)

    expect([status, type]).toEqual([500, 'application/problem+json'])
    expect(body).toMatchObject({ status: 500, errors: [{ file: CONTROLLER, line: 19, message: expect.stringContaining('nope') }] })
  })

  it('shows a syntax error', async () => {
    edit(CONTROLLER, 'export const list =', 'export const list = =')
    const page = await settled(`${url}/projects`, asBrowser)

    await expect.poll(page.text).toContain(`${CONTROLLER}:8:`)
    page.close()
  })

  it('shows why the services failed, with the cause', async () => {
    edit('services.ts', 'const rows', `if (Date.now()) throw new Error('no database', { cause: new Error('refused') })\n  const rows`)

    const { body: { errors } } = await readJson(`${url}/projects`)
    expect(errors[0].message).toMatch(/did not start: Error: no database[^]*Caused by: Error: refused/)
    expect(errors[0].message).toContain('services.ts:')
    expect(errors[0].message).not.toContain('node_modules')
  })

  it('shows that the app stopped later on', async () => {
    edit('services.ts', 'const rows', `setTimeout(() => { throw new Error('late crash') }, 100)\n  const rows`)

    await expect.poll(async () => (await readJson(`${url}/projects`)).body, SLOW)
      .toMatchObject({ errors: [{ message: expect.stringContaining('The app stopped: Error: late crash') }] })
  })

  it('answers a GET that a reload cut off with the new code', async () => {
    edit(CONTROLLER, '.handle(({ params, services }) => Ok([...services.projects.list(params.page ?? 1)]))',
      `.handle(async ({ services }) => {\n    console.log('waiting')\n    await new Promise((resolve) => setTimeout(resolve, 60_000))\n    return Ok([...services.projects.list(1)])\n  })`)
    const response = settled(`${url}/projects`)
    await expect.poll(() => log, SLOW).toContain('waiting')
    write(CONTROLLER, read(CONTROLLER))

    expect((await response).status).toBe(200)
  })

  it('loads .env again after every change, except for variables that are already set', async () => {
    edit(CONTROLLER, '=> Ok([...services.projects.list(params.page ?? 1)])',
      '=> Ok(services.projects.list(1).map((project) => ({ ...project, name: `${process.env.FROM_FILE} ${process.env.SET_OUTSIDE}` })))')
    read('.env') // Restored after the test.
    for (const value of ['first', 'second']) {
      replace('.env', `FROM_FILE=${value}\nSET_OUTSIDE=file\n`)
      expect((await readJson(`${url}/projects`)).body).toMatchObject([{ name: `${value} outside` }])
    }
    rmSync(join(project, '.env'))
    expect((await readJson(`${url}/projects`)).body).toMatchObject([{ name: 'undefined outside' }])
  })

  it('ignores saves without a change, and installed packages', async () => {
    const before = reloads()
    replace(CONTROLLER, read(CONTROLLER))
    write('node_modules/ruzo/extra.js', '')
    await new Promise((resolve) => setTimeout(resolve, 300))

    expect((await settled(`${url}/projects`)).status).toBe(200)
    expect(reloads()).toBe(before)
  })

  it('notices files in new directories, which can be deleted again', async () => {
    mkdirSync(join(project, 'lib/deep'), { recursive: true })
    onTestFinished(() => rmSync(join(project, 'lib'), { recursive: true, force: true }))
    write('lib/deep/broken.ts', 'export const count: number = "one"\n')
    await expect.poll(async () => (await settled(`${url}/projects`)).status, SLOW).toBe(500)

    rmSync(join(project, 'lib'), { recursive: true })
    expect((await settled(`${url}/projects`)).status).toBe(200)
  })

  it('shows source code only under a local name', async () => {
    edit(CONTROLLER, 'export const show', 'export const shwo')
    const page = await settled(`${url}/projects`, { ...asBrowser, host: 'attacker.example' })
    await page.ended

    expect([page.status, page.text()]).toEqual([500, ''])
  })
})

describe.each(['node', 'bun'])('ruzo dev on %s with .env from the start', (runtime) => {
  it('takes the port from it, and forgets its old values', async () => {
    const project = installExample()
    writeFileSync(join(project, '.env'), 'PORT=0\nGREETING=first\n')
    writeFileSync(join(project, 'services.ts'), `${readFileSync(join(project, 'services.ts'), 'utf8')}\nconsole.log('greeting:', process.env.GREETING)\n`)
    const { PORT: _, ...env } = process.env
    const dev = spawn(runtime, [cli, 'dev', '--no-typecheck'], { cwd: project, env, stdio: ['ignore', 'pipe', 'inherit'] })
    const ended = new Promise((resolve) => dev.on('close', resolve))
    onTestFinished(async () => {
      dev.kill()
      await ended
      rmSync(project, { recursive: true, force: true, maxRetries: 10 })
    })
    let log = ''
    dev.stdout.setEncoding('utf8').on('data', (chunk: string) => { log += chunk })

    await expect.poll(() => log, SLOW).toMatch(/greeting: first[^]*Ready/)
    expect(log).not.toContain('localhost:3000')
    writeFileSync(join(project, '.env'), 'PORT=0\nGREETING=second\n')
    await expect.poll(() => log, SLOW).toContain('greeting: second')
  }, 90_000)
})

describe('ruzo dev refuses to start', () => {
  let project: string
  beforeAll(() => { project = installExample() }, 60_000)
  afterAll(() => rmSync(project, { recursive: true, force: true, maxRetries: 10 }))

  it.each([
    ['without an app', ['missing.ts'], 'missing.ts does not exist'],
    ['with a wrong port', ['--port', 'x'], 'The port must be a number'],
    ['without the tsconfig', ['--project', 'missing.json'], '--no-typecheck'],
  ])('%s', async (_, args, message) => {
    const dev = spawn('node', [cli, 'dev', ...args], { cwd: project, stdio: ['ignore', 'ignore', 'pipe'] })
    let errors = ''
    dev.stderr.setEncoding('utf8').on('data', (chunk: string) => { errors += chunk })
    const code = await new Promise((resolve) => dev.on('close', resolve))

    expect(code).toBe(2)
    expect(errors).toContain(message)
  })
})
