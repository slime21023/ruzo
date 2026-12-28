# Runtimes

## Node.js and Bun

```ts
import { serve } from 'ruzo/serve'

const server = await serve(app, { port: 3000, hostname: '127.0.0.1' })
console.log(server.url)
await server.close()
```

The import resolves to the implementation for the runtime. `serve` first loads every controller and creates the services, and fails when they do. `close()` stops accepting connections and waits for the running requests.

Read settings from `process.env` in your start-up file. Neither the core nor actions depend on it. For `.env` files, see [Development](./development#settings-in-env).

## Other WinterTC runtimes

The core uses only the web APIs listed in [ECMA-429](https://min-common-api.proposal.wintertc.org/). Any runtime that provides them can call the app directly:

```ts
const response = await app.fetch(request)
```

Call `await app.ready()` first to find a broken controller or service before the first request does.

Ruzo has no adapters for Cloudflare Workers or Deno and is not tested on them. ECMA-429 defines neither a server entry point nor environment variables, so connecting these is up to you.
