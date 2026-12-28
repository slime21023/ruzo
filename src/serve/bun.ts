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
    // The URL has no host when the client sent an invalid one. Node.js answers the same.
    fetch: async (request) => URL.canParse(request.url) ? app.fetch(request) : new Response(null, { status: 400 }),
    // Without this, Bun answers with a page that shows source code, unless NODE_ENV is production.
    error(error) {
      console.error(error)
      return new Response(null, { status: 500 })
    },
  })
  return { url: server.url.origin, close: () => server.stop() }
}
