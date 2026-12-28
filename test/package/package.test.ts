import { execFileSync, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { installExample, root } from './install-example.ts'

let project: string

const run = (command: string, ...args: string[]): string =>
  execFileSync(command, args, { cwd: project, encoding: 'utf8', stdio: 'pipe' })
const cli = 'node_modules/ruzo/dist/cli/main.js'

beforeAll(() => { project = installExample() })
afterAll(() => rm(project, { recursive: true, force: true }))

async function startServer(runtime: string): Promise<{ process: ChildProcess; url: string }> {
  const child = spawn(runtime, ['main.ts'], { cwd: project, env: { ...process.env, PORT: '0', OPENAPI: 'on' }, stdio: ['ignore', 'pipe', 'inherit'] })
  const [line] = await once(child.stdout, 'data') as [Buffer]
  return { process: child, url: String(line).replace('Listening on ', '').trim() }
}

it('type-checks for its users', () => {
  expect(() => run(join(root, 'node_modules/.bin/tsc'), '-p', '.')).not.toThrow()
})

describe.each(['node', 'bun'])('on %s', (runtime) => {
  it('serves the example and stops on SIGTERM', async () => {
    const { process: child, url } = await startServer(runtime)
    const created = await fetch(`${url}/projects`, {
      method: 'POST', body: '{"name":"new"}', headers: { 'content-type': 'application/json', authorization: 'Bearer ann' },
    })

    expect([created.status, await created.json()]).toEqual([201, { id: 2, name: 'new', owner: 'ann', createdAt: expect.any(String) }])
    expect(await (await fetch(`${url}/projects`)).json()).toHaveLength(2)
    expect((await fetch(`${url}/openapi.json`)).status).toBe(200)
    child.kill('SIGTERM')
    expect(await once(child, 'exit')).toEqual([0, null])
  })

  it('has a CLI that agrees with the committed document', () => {
    expect(run(runtime, cli, 'openapi', '--check')).toContain('up to date')
    expect(run(runtime, cli, 'routes')).toContain('projects.remove')
  })

  it('has a CLI that fails for an outdated document and writes a new one', async () => {
    await writeFile(join(project, 'other.json'), '{}')

    expect(() => run(runtime, cli, 'openapi', '--out', 'other.json', '--check')).toThrow(expect.objectContaining({ status: 1 }))
    run(runtime, cli, 'openapi', '--out', 'other.json')
    expect(await readFile(join(project, 'other.json'), 'utf8')).toBe(await readFile(join(project, 'openapi.json'), 'utf8'))
  })

  it('has a CLI that explains wrong use', () => {
    expect(() => run(runtime, cli, 'nope')).toThrow(expect.objectContaining({ status: 2 }))
    expect(() => run(runtime, cli, 'openapi', 'missing.ts')).toThrow(expect.objectContaining({ status: 2 }))
  })
})
