import type { Filter } from '../core/filter.ts'
import { copyResponse } from './copy-response.ts'

export interface CorsOptions {
  /** Origins that browsers may call from, such as `https://app.example`, or `*` for every site. */
  readonly origins: '*' | readonly string[]
  /** Whether browsers may send cookies. Needs a list of origins. */
  readonly credentials?: boolean
  /** Response headers that scripts may read besides the few that are always visible. */
  readonly exposedHeaders?: readonly string[]
  /** Seconds a browser may remember a preflight answer. Defaults to 600. */
  readonly maxAge?: number
}

/** Finds origins that no browser would ever send, such as one with a trailing slash. */
function assertOrigin(origin: string): void {
  const actual = URL.canParse(origin) ? new URL(origin).origin : 'null'
  if (actual === origin && origin !== 'null') return
  throw new TypeError(`cors() expects an origin such as ${actual === 'null' ? 'https://app.example' : actual}, not "${origin}"`)
}

function assertOptions({ origins, credentials, maxAge }: CorsOptions): void {
  if (origins === '*') {
    if (credentials) throw new TypeError('cors() cannot allow credentials for every origin; list the origins')
  } else {
    if (!Array.isArray(origins) || origins.length === 0) throw new TypeError('cors() needs "*" or a list of origins')
    origins.forEach(assertOrigin)
  }
  if (maxAge !== undefined && !(Number.isInteger(maxAge) && maxAge >= 0)) {
    throw new TypeError(`cors() expects maxAge in whole seconds, not ${String(maxAge)}`)
  }
}

const isPreflight = (request: Request): boolean =>
  request.method === 'OPTIONS' && request.headers.has('origin') && request.headers.has('access-control-request-method')

/**
 * Lets scripts of other sites read the answers, and answers preflights with the methods of the route table.
 * It does not refuse requests: who may call an action is decided by the action.
 */
export function cors(options: CorsOptions): Filter {
  assertOptions(options)
  const { origins, credentials = false, exposedHeaders = [], maxAge = 600 } = options

  const addOrigin = (headers: Headers, origin: string): void => {
    headers.set('access-control-allow-origin', origins === '*' ? '*' : origin)
    if (credentials) headers.set('access-control-allow-credentials', 'true')
  }

  return async (request, next) => {
    const origin = request.headers.get('origin')
    const allowed = origin !== null && (origins === '*' || origins.includes(origin)) ? origin : undefined
    const answer = await next(request)

    // No route answers OPTIONS, so a known path gives a 405 that lists its methods. A 404 stays one.
    const preflight = isPreflight(request) && answer.status === 405
    const response = preflight ? new Response(null, { status: 204 }) : copyResponse(answer)
    const { headers } = response

    if (origins !== '*') headers.append('vary', 'origin')
    if (preflight) headers.append('vary', 'access-control-request-headers')
    if (allowed === undefined) return response

    addOrigin(headers, allowed)
    if (preflight) {
      headers.set('access-control-allow-methods', answer.headers.get('allow') ?? '')
      headers.set('access-control-max-age', String(maxAge))
      const wanted = request.headers.get('access-control-request-headers')
      if (wanted !== null) headers.set('access-control-allow-headers', wanted)
    } else if (exposedHeaders.length > 0) {
      headers.set('access-control-expose-headers', exposedHeaders.join(', '))
    }
    return response
  }
}
