import { startApp } from './app-process.ts'
import type { AppProcess } from './app-process.ts'
import type { Problem } from './problem.ts'
import { watchSources } from './watch-sources.ts'

export type State =
  | { readonly kind: 'running'; readonly url: string }
  | { readonly kind: 'broken'; readonly problems: readonly Problem[] }

export interface SupervisorOptions {
  readonly root: string
  readonly entry: string
  readonly env: NodeJS.ProcessEnv
  readonly checkTypes: (signal: AbortSignal) => Promise<readonly Problem[]>
  readonly onReload: (changed: readonly string[]) => void
  readonly onState: (state: State, durationMs: number) => void
}

export interface Supervisor {
  /** The state for the files as they are on disk now, or undefined when it takes longer than `patienceMs`. */
  current(patienceMs: number): Promise<State | undefined>
  /** Looks for changes that the system did not report. */
  check(): void
  /** Resolves when the app was loaded again or stopped. */
  changed(): Promise<void>
  close(): Promise<void>
}

/** Keeps the newest version of the app running, and knows why when it cannot. */
export function createSupervisor({ root, entry, env, checkTypes, onReload, onState }: SupervisorOptions): Supervisor {
  let state: State | undefined // Undefined from the first sign of a change until the outcome is known.
  let unconfirmed: State | undefined // The state to return to when a save changed nothing.
  let known = Promise.withResolvers<void>()
  let change = Promise.withResolvers<void>()
  let app: AppProcess | undefined
  let checking = new AbortController()
  let isClosed = false

  const suspend = (): void => {
    if (!state) return
    unconfirmed = state
    state = undefined
    known = Promise.withResolvers()
  }

  const publish = (next: State, durationMs: number): void => {
    state = next
    unconfirmed = undefined
    onState(next, durationMs)
    known.resolve()
    change.resolve()
    change = Promise.withResolvers()
  }

  const load = async (): Promise<void> => {
    suspend()
    unconfirmed = undefined
    checking.abort() // Also marks the previous load as outdated.
    checking = new AbortController()
    const { signal } = checking
    const startedAt = performance.now()

    const types = checkTypes(signal)
    // Stopped before the next one starts, so both never hold the same database or file.
    await app?.stop()
    if (signal.aborted) return
    const started = app = startApp(entry, root, env)
    let end: Problem | undefined
    void started.ended.then((problem) => {
      end = problem
      if (!signal.aborted && (state ?? unconfirmed)?.kind === 'running') publish({ kind: 'broken', problems: [problem] }, 0)
    })

    const [url, typeProblems] = await Promise.all([started.listening, types])
    if (signal.aborted) return
    // The app may also have ended after it listened, while its types were still being checked.
    const problems = end ? [end, ...typeProblems] : typeProblems
    const next: State = url !== undefined && problems.length === 0 ? { kind: 'running', url } : { kind: 'broken', problems }
    publish(next, performance.now() - startedAt)
  }

  const sources = watchSources(root, {
    onTouch: suspend,
    onSettled(changed) {
      if (changed.length > 0) {
        onReload(changed)
        void load()
      } else if (unconfirmed) {
        state = unconfirmed
        unconfirmed = undefined
        known.resolve()
      }
    },
  })
  void load()
  const check = (): void => { if (state) sources.check() }

  return {
    check,
    async current(patienceMs) {
      check()
      const patience = Promise.withResolvers<void>()
      const timer = setTimeout(patience.resolve, patienceMs)
      let isOver = false
      void patience.promise.then(() => { isOver = true })
      while (!state && !isOver) await Promise.race([known.promise, patience.promise])
      clearTimeout(timer)
      return state
    },
    changed: () => change.promise,
    async close() {
      if (isClosed) return
      isClosed = true
      checking.abort()
      sources.close()
      await app?.stop()
    },
  }
}
