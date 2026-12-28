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

/** Path parameters are required and default to strings; every other parameter is an optional query parameter. */
type RouteParams<TPattern extends string, TParams> = Flatten<
  & { [K in PathNames<TPattern>]: K extends keyof TParams ? ParamValue<TParams[K]> : string }
  & { [K in Exclude<keyof TParams, PathNames<TPattern>>]?: ParamValue<TParams[K]> }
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

function defineRoute<TPattern extends string, TParams extends ParamMap>(
  method: string,
  pattern: TPattern,
  params: TParams | undefined,
): Route<RouteParams<TPattern, TParams>> {
  const names = pathNames(pattern)
  const path: ParamMap = Object.fromEntries(names.map((name) => [name, params?.[name] ?? str]))
  const query: ParamMap = Object.fromEntries(Object.entries(params ?? {}).filter(([name]) => !names.includes(name)))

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
  // The public type is computed from the pattern, which the implementation cannot follow.
  return Object.assign(buildCall, { method, pattern, path, query }) as unknown as Route<RouteParams<TPattern, TParams>>
}

const forMethod = (method: string) =>
  <const TPattern extends string, TParams extends ParamMap = {}>(
    pattern: TPattern,
    params?: TParams,
  ): Route<RouteParams<TPattern, TParams>> => defineRoute(method, pattern, params)

/** Also answers HEAD, without a body. */
export const GET = forMethod('GET')
export const POST = forMethod('POST')
export const PUT = forMethod('PUT')
export const PATCH = forMethod('PATCH')
export const DELETE = forMethod('DELETE')
