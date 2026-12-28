import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { checkTypes, findCompiler } from './check-types.ts'
import { createDevServer } from './dev-server.ts'
import { formatLocation } from './problem-page.ts'
import type { Problem } from './problem.ts'
import { createSupervisor } from './supervisor.ts'

export interface DevOptions {
  readonly entry: string | undefined
  readonly port: string
  readonly project: string
  readonly typecheck: boolean
  /** The variables for the app, without those of `.env`, which it reads itself. */
  readonly env: NodeJS.ProcessEnv
}

const DEFAULT_ENTRIES = ['app.ts', 'app.js', 'src/app.ts', 'src/app.js']

function findEntry(root: string, given: string | undefined): string {
  const file = (given === undefined ? DEFAULT_ENTRIES : [given]).find((candidate) => existsSync(resolve(root, candidate)))
  if (file === undefined) {
    throw new Error(given === undefined ? `No app found; create ${DEFAULT_ENTRIES[0]} or pass its path` : `${given} does not exist`)
  }
  return resolve(root, file)
}

function readPort(text: string): number {
  const port = Number(text)
  if (!/^\d+$/.test(text) || port > 65_535) throw new Error(`The port must be a number up to 65535, not "${text}"`)
  return port
}

/** Refuses to go on without type checks unless told so, because a missing check would look like a passed one. */
function createTypeCheck(root: string, { project, typecheck }: DevOptions): (signal: AbortSignal) => Promise<readonly Problem[]> {
  if (!typecheck) return async () => []
  const compiler = findCompiler(root)
  if (!compiler) throw new Error('Cannot check types without TypeScript; install typescript or pass --no-typecheck')
  if (!existsSync(resolve(root, project))) throw new Error(`Cannot check types without ${project}; create it, or pass --project or --no-typecheck`)
  return (signal) => checkTypes(root, compiler, project, signal)
}

function printProblems(problems: readonly Problem[], url: string): void {
  for (const { title, summary, location } of problems) {
    console.error(`\n✗ ${location ? `${formatLocation(location)} ` : ''}${title}\n  ${summary.replaceAll('\n', '\n  ')}`)
  }
  console.error(`\nFull messages: ${url}`)
}

/** Serves the app until the process is told to stop. */
export async function runDev(options: DevOptions): Promise<number> {
  const root = process.cwd()
  const entry = findEntry(root, options.entry)
  const port = readPort(options.port)
  const check = createTypeCheck(root, options)
  let url = ''

  const supervisor = createSupervisor({
    root,
    entry,
    env: options.env,
    checkTypes: check,
    onReload: (changed) => console.log(`\n↻ ${changed.join(', ')}`),
    onState(state, durationMs) {
      if (state.kind === 'running') console.log(`✓ Ready in ${Math.round(durationMs)} ms`)
      else printProblems(state.problems, url)
    },
  })
  const server = createDevServer(supervisor, root)
  try {
    server.listen(port, 'localhost')
    await once(server, 'listening') // Rejects when the port is taken.
  } catch (error) {
    await supervisor.close()
    throw error
  }
  const address = server.address()
  url = `http://localhost:${typeof address === 'object' && address ? address.port : port}`
  const runtime = process.versions.bun ? `Bun ${process.versions.bun}` : `Node.js ${process.versions.node}`
  console.log(`${relative(root, entry)} on ${url} (${runtime}${options.typecheck ? '' : ', types are not checked'})`)
  console.log('This loads the app itself, so a start-up file such as main.ts does not run.')

  const stopped = Promise.withResolvers<void>()
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stopped.resolve())
  await stopped.promise
  await supervisor.close()
  return 0
}
