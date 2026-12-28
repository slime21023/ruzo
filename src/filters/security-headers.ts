import type { Filter } from '../core/filter.ts'
import { copyResponse } from './copy-response.ts'

/** What OWASP recommends for every answer of a REST API. */
const DEFAULTS = {
  'cache-control': 'no-store',
  'content-security-policy': "frame-ancestors 'none'",
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
} as const

export type SecurityHeader = keyof typeof DEFAULTS

/** Another value for a header, or false to leave it out. */
export type SecurityHeadersOptions = { readonly [K in SecurityHeader]?: string | false }

/** Adds the headers to every answer that does not set them itself. */
export function securityHeaders(options: SecurityHeadersOptions = {}): Filter {
  const unknown = Object.keys(options).find((name) => !Object.hasOwn(DEFAULTS, name))
  if (unknown !== undefined) {
    throw new TypeError(`securityHeaders() does not know "${unknown}", only ${Object.keys(DEFAULTS).join(', ')}`)
  }
  const chosen: Readonly<Record<string, string | false>> = { ...DEFAULTS, ...options }
  // Created once here, so that an invalid value fails before the first request.
  const defaults = new Headers(Object.entries(chosen).filter((entry): entry is [string, string] => entry[1] !== false))

  return async (request, next) => {
    const response = copyResponse(await next(request))
    for (const [name, value] of defaults) {
      if (!response.headers.has(name)) response.headers.set(name, value)
    }
    return response
  }
}
