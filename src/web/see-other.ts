import { reply } from '../core/result.ts'
import type { Result, ResultOptions } from '../core/result.ts'
import type { Call } from '../core/route.ts'

/** Sends the browser to a page of this app, usually after a form. Reloading that page does not send the form again. */
export function SeeOther(to: Call, { headers }: ResultOptions = {}): Result<303, undefined> {
  // Browsers follow a 303 with GET, whatever method the route has.
  if (to.method !== 'GET') throw new TypeError(`SeeOther() needs a GET route, not ${to.method} ${to.url}`)
  return reply(303, undefined, { headers: { ...headers, location: to.url } })
}
