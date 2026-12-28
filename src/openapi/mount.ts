import type { App } from '../core/app.ts'
import { problem } from '../core/problem.ts'

export interface MountOptions {
  readonly path: `/${string}`
  /** A setting, or a question asked for each request. When it is off, the path behaves as if nothing were mounted. */
  readonly enabled: boolean | ((request: Request) => boolean | Promise<boolean>)
  /** Loaded on the first request that needs it, then kept. */
  readonly document: () => object | Promise<object>
}

/** Serves an OpenAPI document next to an app. */
export function mountOpenApi(app: App, { path, enabled, document }: MountOptions): App {
  let loading: Promise<string> | undefined

  const load = (): Promise<string> => loading ??= (async () => JSON.stringify(await document()))()

  const serveDocument = async (request: Request): Promise<Response> => {
    try {
      const isEnabled = typeof enabled === 'function' ? await enabled(request) : enabled
      if (!isEnabled) return await app.fetch(request)
      return new Response(await load(), { headers: { 'content-type': 'application/json' } })
    } catch (error) {
      loading = undefined // The next request may succeed.
      console.error(error)
      return problem(500)
    }
  }

  return {
    ready: app.ready,
    fetch: async (request) =>
      request.method === 'GET' && new URL(request.url).pathname === path ? serveDocument(request) : app.fetch(request),
  }
}
