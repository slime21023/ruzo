import { Refusal } from '../core/refusal.ts'

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Whether another site made the browser send this request. Works like `CrossOriginProtection` of Go's net/http:
 * current browsers say so in `sec-fetch-site`, older ones send `origin`. Without either it is no browser,
 * or one that sent the request from this site.
 */
function isForged(request: Request): boolean {
  if (SAFE_METHODS.has(request.method)) return false
  const site = request.headers.get('sec-fetch-site')
  if (site !== null) return site !== 'same-origin' && site !== 'none'
  const origin = request.headers.get('origin')
  if (origin === null) return false
  return !URL.canParse(origin) || new URL(origin).host !== new URL(request.url).host
}

/** Answers 403 to a request that could misuse the cookies of a signed-in user. */
export function refuseForged(request: Request): void {
  if (isForged(request)) throw new Refusal(403, [{ message: 'Expected a request from this site' }])
}
