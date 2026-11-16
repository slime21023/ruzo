# Transformations

Three small filters change requests and responses:

| Filter | Use it to |
| --- | --- |
| `mapRequest((request, ctx) => request)` | Pass a different request to the next handler |
| `mapResponse((response, request, ctx) => response)` | Replace the response that comes back |
| `responseHeaders(headers)` | Set headers on every response |

<<< @/examples/filters.ts#transforms

This example defaults `Accept-Language` to `en`, preserves existing values, and forwards the same body bytes. `bodyLimit` runs first and rejects bodies over 64 KiB with 413. The transformation reads the accepted body into an ArrayBuffer before rebuilding the request; a bodyless request stays bodyless. It preserves the URL, method, headers, and cancellation signal.

The original body is consumed once. This recipe buffers small requests, so keep streaming uploads outside this stack. Other Request metadata is not copied by this recipe. Use `lazyRequest: false` and native Request construction when full native interoperability is needed.

- Callbacks may be async. Errors they throw propagate to outer filters.
- `responseHeaders` replaces headers with the same name and keeps all others, including repeated `Set-Cookie` headers. The response body is not read.
- A callback sees the context at its own position: a filter outside the router does not see `ctx.params`.
- Rebuilding from URL and headers alone discards a body. Use the bounded example above, or deliberately handle streaming on your target runtime. `new Request(request, init)` does not work on the Node.js adapter by default; see [Node.js](/runtimes/#node-js).
