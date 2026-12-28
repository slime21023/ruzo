import type { Fetchable, ServeOptions, Server } from './types.ts'

export type { Fetchable, ServeOptions, Server } from './types.ts'

// Bun closes a connection after 10 seconds without traffic, which would cut off slow actions. This is its maximum.
const IDLE_TIMEOUT_SECONDS = 255

export async function serve(app: Fetchable, { port = 3000, hostname }: ServeOptions = {}): Promise<Server> {
  await app.ready?.()
  const server = Bun.serve({
    port,
    ...(hostname === undefined ? {} : { hostname }),
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    maxRequestBodySize: Number.MAX_SAFE_INTEGER, // The action limits its body, as on Node.js.
    fetch: (request) => app.fetch(request),
  })
  return { url: server.url.origin, close: () => server.stop() }
}
