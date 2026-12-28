import type { Route } from './route.ts'

export interface FilterTarget {
  /** Controller and action, such as `projects.show`. */
  readonly name: string
  readonly route: Route<any>
}

/**
 * Extension point: wraps every request, including those that match no route; `target` is then undefined.
 * The first filter in the list is the outermost.
 */
export type Filter = (
  request: Request,
  next: (request: Request) => Promise<Response>,
  target: FilterTarget | undefined,
) => Response | Promise<Response>

export function applyFilters(
  filters: readonly Filter[],
  target: FilterTarget | undefined,
  handle: (request: Request) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return filters.reduceRight<(request: Request) => Promise<Response>>(
    (next, filter) => async (request) => filter(request, next, target),
    handle,
  )
}
