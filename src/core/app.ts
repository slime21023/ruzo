import { isAction } from './action.ts'
import type { Action } from './action.ts'
import { describeValue } from './describe-value.ts'
import { applyFilters } from './filter.ts'
import type { Filter, FilterTarget } from './filter.ts'
import { describeIssues } from './media.ts'
import type { ReplyWriter } from './media.ts'
import { problem } from './problem.ts'
import { assertByteLimit } from './read-body.ts'
import { Refusal } from './refusal.ts'
import type { Result } from './result.ts'
import { createRouteTable, readParams } from './route-table.ts'
import type { Entry, Match } from './route-table.ts'
import type { Route, Routes } from './route.ts'

type ActionFor<TRoute, S> = TRoute extends Route<infer P> ? Action<P, S, keyof P> : never

/** A controller is an ES module that exports one action for each of its routes. */
export type ControllerFor<TGroup, S> = { readonly [K in keyof TGroup]: ActionFor<TGroup[K], S> }

type Lazy<T> = T | (() => Promise<T>)

export interface AppOptions<TRoutes extends Routes, S> {
  readonly routes: TRoutes
  /** Modules, or functions that import them on first use. */
  readonly controllers: { readonly [K in keyof TRoutes]: Lazy<ControllerFor<TRoutes[K], NoInfer<S>>> }
  /**
   * Creates what every action shares, such as a connection pool. Runs once for the whole app, and again only if it
   * failed. Values that belong to one request come from a `load` step instead.
   */
  readonly services: () => S | Promise<S>
  readonly filters?: readonly Filter[]
  /** Limit for actions whose `body` step and body format set none. Defaults to 1 MiB. */
  readonly maxBodyBytes?: number
  /**
   * Receives every error that became a 500, and those of a streamed answer. The latter come after the status was sent,
   * so the connection is cut instead. Defaults to `console.error`.
   */
  readonly onError?: (error: unknown, context: ErrorContext) => void
}

export interface ErrorContext {
  readonly request: Request
  /** The matched action, or undefined when no route matched. */
  readonly target: FilterTarget | undefined
}

/** One route together with the action that implements it. */
export interface Operation {
  readonly name: string
  readonly controller: string
  readonly route: Route<any>
  readonly action: Action<any, any>
}

export interface App {
  /** Answers a request. Never rejects, and ignores any further arguments a runtime passes. */
  readonly fetch: (request: Request) => Promise<Response>
  /** Loads and checks every controller, and lists the operations. Never creates services. */
  readonly operations: () => Promise<readonly Operation[]>
  /** Loads every controller and creates the services. `serve` waits for it, so a broken app does not start. */
  readonly ready: () => Promise<void>
}

/** Passes a stream on and reports its failure, which comes too late for a 500. */
function reportFailure(source: ReadableStream<Uint8Array>, report: (error: unknown) => void): ReadableStream<Uint8Array> {
  const reader = source.getReader()
  let isCancelled = false
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (isCancelled) return // The client left while this read was waiting.
        if (done) controller.close()
        else controller.enqueue(value)
      } catch (error) {
        report(error)
        controller.error(error)
      }
    },
    cancel(reason) {
      isCancelled = true
      return reader.cancel(reason)
    },
  }, { highWaterMark: 0 }) // Nothing is read before the client asks for it.
}

async function toResponse(
  operation: string,
  result: Result,
  writer: ReplyWriter<unknown> | undefined,
  report: (error: unknown) => void,
): Promise<Response> {
  if (!writer) throw new TypeError(`${operation} returned the undeclared status ${result.status}`)
  const written = await writer.write(result.body)
  if (written.issues) {
    throw new TypeError(`${operation} returned a ${result.status} body that does not fit its declaration (${describeIssues(written.issues)})`)
  }

  const headers = new Headers()
  const media = writer.describe()
  if (media) headers.set('content-type', media.contentType)
  for (const [name, values] of Object.entries(result.headers)) {
    if (name.toLowerCase() === 'content-type') headers.delete(name) // Replaces the one of the writer.
    for (const value of [values].flat()) headers.append(name, value)
  }
  const body = written.value instanceof ReadableStream ? reportFailure(written.value, report) : written.value
  return new Response(body, { status: result.status, headers })
}

function withoutBody(response: Response): Response {
  if (!response.body) return response
  // Nobody will read it; cancelling lets a streaming action stop. A failure to cancel changes nothing here.
  response.body.cancel().catch(() => undefined)
  return new Response(null, { status: response.status, headers: response.headers })
}

/** Joins routes, controllers and services. Names and types that do not match are compile errors. */
export function createApp<TRoutes extends Routes, S>(options: AppOptions<TRoutes, S>): App {
  assertByteLimit('maxBodyBytes', options.maxBodyBytes)
  const table = createRouteTable(options.routes)
  const controllers: Readonly<Record<string, unknown>> = options.controllers

  const loadController = async (name: string): Promise<object> => {
    const source = controllers[name]
    const module: unknown = typeof source === 'function' ? await source() : source
    if (typeof module !== 'object' || module === null) throw new TypeError(`The controller ${name} is ${describeValue(module)}, not a module`)
    return module
  }

  const describeMissing = ({ name, route }: Entry): string => `${name} has no action for ${route.method} ${route.pattern}`

  const loadAction = async (entry: Entry): Promise<Action<any, any>> => {
    const found: unknown = Reflect.get(await loadController(entry.controller), entry.action)
    if (!isAction(found)) throw new TypeError(describeMissing(entry))
    return found
  }

  const operations = async (): Promise<readonly Operation[]> => {
    const modules = new Map(await Promise.all(
      Object.keys(options.routes).map(async (name) => [name, await loadController(name)] as const),
    ))
    const listed: Operation[] = []
    const mistakes: string[] = [] // All of them, because a renamed action is both missing and without a route.
    for (const entry of table.entries) {
      const action: unknown = Reflect.get(modules.get(entry.controller) ?? {}, entry.action)
      if (isAction(action)) listed.push({ name: entry.name, controller: entry.controller, route: entry.route, action })
      else mistakes.push(describeMissing(entry))
    }
    const routed = new Set(listed.map(({ action }) => action))
    for (const [controller, module] of modules) {
      for (const [name, value] of Object.entries(module)) {
        if (isAction(value) && !routed.has(value)) mistakes.push(`${controller}.${name} is an action without a route`)
      }
    }
    if (mistakes.length > 0) throw new TypeError(mistakes.join('\n'))
    return listed
  }

  let creating: Promise<S> | undefined
  const getServices = (): Promise<S> => creating ??= (async () => options.services())().catch((error: unknown) => {
    creating = undefined // The next request may succeed.
    throw error
  })

  const answer = async (request: Request, url: URL, match: Match): Promise<Response> => {
    if (match.kind === 'malformed') return problem(400)
    if (match.kind === 'not-found') return problem(404)
    if (match.kind === 'method-not-allowed') return problem(405, undefined, { allow: match.allow })

    const { entry, segments } = match
    const read = readParams(entry.route, entry.segments, segments, url.searchParams)
    if ('issues' in read) return problem(400, read.issues)

    const action = await loadAction(entry)
    const services = await getServices()
    const outcome = await action.run(read.params, { request, services, maxBodyBytes: options.maxBodyBytes })
    if (outcome instanceof Refusal) return problem(outcome.status, outcome.errors)
    return toResponse(entry.name, outcome, action.returns[outcome.status], (error) => report(error, { request, target: entry }))
  }

  const report = (error: unknown, context: ErrorContext): void => {
    try {
      if (options.onError) options.onError(error, context)
      else console.error(`${context.target?.name ?? 'A request without a route'} failed:`, error)
    } catch (reportError) {
      console.error(reportError)
    }
  }

  const guard = async (context: ErrorContext, work: () => Promise<Response>): Promise<Response> => {
    try {
      return await work()
    } catch (error) {
      report(error, context)
      return problem(500)
    }
  }

  return {
    async fetch(request) {
      // Bun passes a URL without a host when the client sent an invalid one.
      if (!URL.canParse(request.url)) return problem(400)
      const url = new URL(request.url)
      const match = table.find(request.method, url.pathname)
      const target = match.kind === 'found' ? match.entry : undefined
      // Guarded twice: filters see a 500 for a failed action, and a failing filter still gets an answer.
      const handle = applyFilters(options.filters ?? [], target, (inner) => guard({ request: inner, target }, () => {
        if (inner.url !== request.url || inner.method !== request.method) {
          throw new TypeError('A filter changed the URL or method, but the route was already chosen')
        }
        return answer(inner, url, match)
      }))
      const response = await guard({ request, target }, () => handle(request))
      return request.method === 'HEAD' ? withoutBody(response) : response
    },
    operations,
    async ready() {
      await operations()
      await getServices()
    },
  }
}
