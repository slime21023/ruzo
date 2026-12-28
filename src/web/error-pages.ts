import { describeValue } from '../core/describe-value.ts'
import type { Filter } from '../core/filter.ts'
import { isResult } from '../core/result.ts'
import type { Result } from '../core/result.ts'
import { Html } from './html.ts'

export interface ErrorPage {
  readonly status: number
  readonly request: Request
}

/** Creates the page for an error, or `SeeOther(…)` to go elsewhere, such as to the sign-in page for 401. */
export type RenderErrorPage = (error: ErrorPage) => Html | Result<303, undefined> | Promise<Html | Result<303, undefined>>

const PROBLEM_TYPE = 'application/problem+json'

/**
 * Shows Ruzo's own errors, such as 404, as pages to browsers. API clients still get JSON.
 * Answers that an action declares are never replaced.
 */
export const errorPages = (render: RenderErrorPage): Filter => async (request, next) => {
  const response = await next(request)
  if (response.headers.get('content-type') !== PROBLEM_TYPE) return response

  const headers = new Headers(response.headers)
  headers.append('vary', 'accept')
  if (!request.headers.get('accept')?.includes('text/html')) return new Response(response.body, { status: response.status, headers })

  const page: unknown = await render({ status: response.status, request })
  headers.delete('content-type')
  if (isResult(page) && page.status === 303) {
    for (const [name, values] of Object.entries(page.headers)) {
      for (const value of [values].flat()) headers.append(name, value)
    }
    return new Response(null, { status: 303, headers })
  }
  if (!(page instanceof Html)) throw new TypeError(`errorPages() needs html\`…\` or SeeOther(), not ${describeValue(page)}`)
  headers.set('content-type', 'text/html; charset=utf-8')
  return new Response(page.toString(), { status: response.status, headers })
}
