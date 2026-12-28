import type { Filter } from '../core/filter.ts'

export interface OpenApiDocumentOptions {
  readonly path: `/${string}`
  /** A setting, or a question asked for each request. When it is off, the path is answered like any unknown one. */
  readonly enabled: boolean | ((request: Request) => boolean | Promise<boolean>)
  /** Loaded on the first request that needs it, then kept. */
  readonly document: () => object | Promise<object>
}

/** A filter that serves an OpenAPI document. Filters listed before it, such as a log, also see these requests. */
export function openApiDocument({ path, enabled, document }: OpenApiDocumentOptions): Filter {
  let loading: Promise<string> | undefined
  const load = (): Promise<string> => loading ??= (async () => JSON.stringify(await document()))().catch((error: unknown) => {
    loading = undefined // The next request may succeed.
    throw error
  })

  return async (request, next) => {
    const isRead = request.method === 'GET' || request.method === 'HEAD'
    if (!isRead || new URL(request.url).pathname !== path) return next(request)
    const isEnabled = typeof enabled === 'function' ? await enabled(request) : enabled
    if (isEnabled !== true) return next(request)
    return new Response(await load(), { headers: { 'content-type': 'application/json' } })
  }
}
