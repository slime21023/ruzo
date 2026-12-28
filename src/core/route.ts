import { str } from './param.ts'
import type { Param } from './param.ts'

/** A method and a URL, ready to be requested. */
export interface Call {
  readonly method: string
  readonly url: string
}

// Each Param has its own value type, so a mixed record can only be described with `any`.
export type ParamMap = Readonly<Record<string, Param<any>>>

/** Where an action lives: method and URL only. Calling it builds the URL. */
export interface Route<P> {
  (...params: {} extends P ? [params?: P] : [params: P]): Call
  readonly method: string
  readonly pattern: string
  readonly path: ParamMap
  readonly query: ParamMap
  /** Carries the parameter types; never set at run time. */
  readonly _params?: P
}

export type Routes = Readonly<Record<string, Readonly<Record<string, Route<any>>>>>

type PathNames<TPattern extends string> = TPattern extends `${infer THead}/${infer TRest}`
  ? PathNames<THead> | PathNames<TRest>
  : TPattern extends `:${infer TName}` ? TName : never

type ParamValue<T> = T extends Param<infer TValue> ? TValue : never
type Flatten<T> = { [K in keyof T]: T[K] } & {}

type Refuse<TNames extends PropertyKey> = { readonly [K in TNames]: never }

export interface RouteOptions<TPattern extends string, TPath, TQuery> {
  /** Types of the path parameters. Those left out are strings; a name that is not in the pattern is an error. */
  readonly params?: TPath & Refuse<Exclude<keyof TPath, PathNames<TPattern>>>
  /** Query parameters, all optional. Actions receive them together with the path parameters, so names must differ. */
  readonly query?: TQuery & Refuse<keyof TQuery & PathNames<TPattern>>
}

/** What a URL is built from and what an action receives: path and query parameters together. */
type RouteParams<TPattern extends string, TPath, TQuery> = Flatten<
  & { [K in PathNames<TPattern>]: K extends keyof TPath ? ParamValue<TPath[K]> : string }
  & { [K in keyof TQuery]?: ParamValue<TQuery[K]> }
>

const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

function pathNames(pattern: string): string[] {
  if (!pattern.startsWith('/')) throw new TypeError(`Route "${pattern}" must start with "/"`)
  if (/[?#]/.test(pattern)) throw new TypeError(`Route "${pattern}" must not contain a query or fragment`)

  const names: string[] = []
  for (const segment of pattern.split('/')) {
    if (segment === '.' || segment === '..') throw new TypeError(`Route "${pattern}" must not contain "${segment}"`)
    if (!segment.startsWith(':')) continue
    const name = segment.slice(1)
    if (!PARAM_NAME.test(name)) throw new TypeError(`Route "${pattern}" has an invalid parameter name "${name}"`)
    if (names.includes(name)) throw new TypeError(`Route "${pattern}" uses the parameter "${name}" twice`)
    names.push(name)
  }
  return names
}

function formatPathValue(pattern: string, name: string, param: Param<any>, value: unknown): string {
  const text = param.format(value)
  // URL parsers resolve dot segments even when escaped, so these would silently point somewhere else.
  if (text === '' || text === '.' || text === '..') {
    throw new TypeError(`"${text}" cannot be used for "${name}" in "${pattern}"`)
  }
  return encodeURIComponent(text)
}

function defineRoute(method: string, pattern: string, params: ParamMap, query: ParamMap): Route<any> {
  const names = pathNames(pattern)
  const unknown = Object.keys(params).find((name) => !names.includes(name))
  if (unknown !== undefined) throw new TypeError(`Route "${pattern}" has no path parameter "${unknown}"`)
  const repeated = Object.keys(query).find((name) => names.includes(name))
  if (repeated !== undefined) throw new TypeError(`Route "${pattern}" uses "${repeated}" in both its path and its query`)
  const path: ParamMap = Object.fromEntries(names.map((name) => [name, params[name] ?? str]))

  const buildCall = (values: Readonly<Record<string, unknown>> = {}): Call => {
    const segments = pattern.split('/').map((segment) => {
      const name = segment.slice(1)
      const param = segment.startsWith(':') ? path[name] : undefined
      return param ? formatPathValue(pattern, name, param, values[name]) : encodeURIComponent(segment)
    })
    const search = new URLSearchParams()
    for (const [name, param] of Object.entries(query)) {
      if (values[name] !== undefined) search.set(name, param.format(values[name]))
    }
    const url = segments.join('/')
    return { method, url: search.size > 0 ? `${url}?${search}` : url }
  }
  return Object.assign(buildCall, { method, pattern, path, query })
}

const forMethod = (method: string) =>
  <const TPattern extends string, TPath extends ParamMap = {}, TQuery extends ParamMap = {}>(
    pattern: TPattern,
    { params, query }: RouteOptions<TPattern, TPath, TQuery> = {},
  ): Route<RouteParams<TPattern, TPath, TQuery>> => defineRoute(method, pattern, params ?? {}, query ?? {})

/** Also answers HEAD, without a body. */
export const GET = forMethod('GET')
export const POST = forMethod('POST')
export const PUT = forMethod('PUT')
export const PATCH = forMethod('PATCH')
export const DELETE = forMethod('DELETE')
