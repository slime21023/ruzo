import { spawn } from 'node:child_process'
import { extname, join } from 'node:path'
import type { RunnerMessage } from './app-runner.ts'
import { toProblem } from './describe-error.ts'
import type { Problem } from './problem.ts'

const KILL_AFTER_MS = 2000
/** TypeScript when run from source, JavaScript when installed. */
const RUNNER = join(import.meta.dirname, `app-runner${extname(import.meta.filename)}`)

export interface AppProcess {
  /** The address once the app accepts requests, or undefined when it ended before that. */
  readonly listening: Promise<string | undefined>
  /** Why the process ended. */
  readonly ended: Promise<Problem>
  stop(): Promise<void>
}

/** Starts one version of the app. Each gets a process of its own, because loaded ES modules cannot be unloaded. */
export function startApp(entry: string, root: string, env: NodeJS.ProcessEnv): AppProcess {
  const child = spawn(process.execPath, [RUNNER, entry], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
  const listening = Promise.withResolvers<string | undefined>()
  const ended = Promise.withResolvers<Problem>()
  let hasListened = false
  let failure: string | undefined

  const end = (reason: string): void => {
    ended.resolve(toProblem(hasListened ? 'The app stopped' : 'The app did not start', failure ?? reason, root))
    listening.resolve(undefined)
  }
  child.on('message', (message) => {
    const received = message as RunnerMessage // Only app-runner.ts writes to this channel.
    if (received.kind === 'failed') {
      failure = received.text
      return
    }
    hasListened = true
    listening.resolve(received.url)
  })
  child.on('error', (error) => end(error.message))
  child.on('close', (code, signal) => end(`Its process ended with ${signal ?? `exit code ${code}`}. The terminal may say more.`))

  return {
    listening: listening.promise,
    ended: ended.promise,
    async stop() {
      child.kill()
      const force = setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS)
      await ended.promise
      clearTimeout(force)
    },
  }
}
