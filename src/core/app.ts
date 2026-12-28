import type { Action } from './action.ts'
import { applyFilters } from './filter.ts'
import type { Filter } from './filter.ts'
import type { ReplyWriter } from './media.ts'
import { problem } from './problem.ts'
import { Refusal } from './refusal.ts'
import type { Result } from './result.ts'
import { createRouteTable, readParams } from './route-table.ts'
import type { Entry, Match } from './route-table.ts'
import type { Route, Routes } from './route.ts'

type ActionFor<TRoute, S> = TRoute extends Route<infer P> ? Action<P, S> : never

/** A controller is an ES module that exports one action for each of its routes. */
export type ControllerFor<TGroup, S> = { readonly [K in keyof TGroup]: ActionFor<TGroup[K], S> }

type Lazy<T> = T | (() => Promise<T>)

export interface AppOptions<TRoutes extends Routes, S> {
  readonly routes: TRoutes
  /** Modules, or functions that import them on first use. */
  readonly controllers: { readonly [K in keyof TRoutes]: Lazy<ControllerFor<TRoutes[K], NoInfer<S>>> }
  /** Called once for each request that matches a route. */
  readonly services: (request: Request) => S | Promise<S>
  readonly filters?: readonly Filter[]
  /** Limit for actions that set none of their own. Defaults to 1 MiB. */
  readonly maxBodyBytes?: number
  /** Receives every error that became a 500. Defaults to `console.error`. */
  readonly onError?: (error: unknown, request: Request) => void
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
  readonly ready: () => Promise<readonly Operation[]>
}

async function toResponse(operation: string, result: Result, writer: ReplyWriter<unknown> | undefined): Promise<Response> {
  if (!writer) throw new TypeError(`${operation} returned the undeclared status ${result.status}`)
  const written = await writer.write(result.body)
  if (written.issues) {
    const reasons = written.issues.map(({ path = [], message }) => `/${path.join('/')}: ${message}`).join('; ')
    throw new TypeError(`${operation} returned a ${result.status} body that does not fit its declaration (${reasons})`)
  }

  const headers = new Headers()
  const media = writer.describe()
  if (media) headers.set('content-type', media.contentType)
  for (const [name, values] of Object.entries(result.headers)) {
    if (name.toLowerCase() === 'content-type') headers.delete(name) // Replaces the one of the writer.
    for (const value of [values].flat()) headers.append(name, value)
  }
  return new Response(written.value, { status: result.status, headers })
}

function withoutBody(response: Response): Response {
  if (!response.body) return response
  // Nobody will read it; cancelling lets a streaming action stop. A failure to cancel changes nothing here.
  response.body.cancel().catch(() => undefined)
  return new Response(null, { status: response.status, headers: response.headers })
}

/** Joins routes, controllers and services. Names and types that do not match are compile errors. */
export function createApp<TRoutes extends Routes, S>(options: AppOptions<TRoutes, S>): App {
  const table = createRouteTable(options.routes)
  const controllers: Readonly<Record<string, unknown>> = options.controllers

  const loadAction = async ({ controller, action, name }: Entry): Promise<Action<any, any>> => {
    const source = controllers[controller]
    const module: unknown = typeof source === 'function' ? await source() : source
    const found: unknown = typeof module === 'object' && module !== null ? Reflect.get(module, action) : undefined
    if (typeof found !== 'object' || found === null || !('run' in found)) throw new TypeError(`${name} has no action`)
    // Checked at compile time by ControllerFor; the test above catches untyped callers.
    return found as Action<any, any>
  }

  const answer = async (request: Request, url: URL, match: Match): Promise<Response> => {
    if (match.kind === 'malformed') return problem(400)
    if (match.kind === 'not-found') return problem(404)
    if (match.kind === 'method-not-allowed') return problem(405, undefined, { allow: match.allow })

    const { entry, segments } = match
    const read = readParams(entry.route, entry.segments, segments, url.searchParams)
    if ('issues' in read) return problem(400, read.issues)

    const action = await loadAction(entry)
    const services = await options.services(request)
    const outcome = await action.run(read.params, { request, services, maxBodyBytes: options.maxBodyBytes })
    if (outcome instanceof Refusal) return problem(outcome.status, outcome.errors)
    return toResponse(entry.name, outcome, action.returns[outcome.status])
  }

  const report = (error: unknown, request: Request): void => {
    try {
      if (options.onError) options.onError(error, request)
      else console.error(error)
    } catch (reportError) {
      console.error(reportError)
    }
  }

  const guard = async (request: Request, work: () => Promise<Response>): Promise<Response> => {
    try {
      return await work()
    } catch (error) {
      report(error, request)
      return problem(500)
    }
  }

  return {
    async fetch(request) {
      const url = new URL(request.url)
      const match = table.find(request.method, url.pathname)
      const target = match.kind === 'found' ? match.entry : undefined
      // Guarded twice: filters see a 500 for a failed action, and a failing filter still gets an answer.
      const handle = applyFilters(options.filters ?? [], target, (inner) => guard(inner, () => answer(inner, url, match)))
      const response = await guard(request, () => handle(request))
      return request.method === 'HEAD' ? withoutBody(response) : response
    },
    ready: () => Promise.all(table.entries.map(async (entry) => ({
      name: entry.name,
      controller: entry.controller,
      route: entry.route,
      action: await loadAction(entry),
    }))),
  }
}
