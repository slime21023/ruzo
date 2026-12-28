# Changelog

All notable changes to this project are recorded here. The project follows [Semantic Versioning](https://semver.org/); while the version is `0.x`, minor versions may contain breaking changes.

## 0.1.0-beta.0 (2026-12-28)

The first version on npm, as a preview under the tag `beta`. Ruzo is redesigned from scratch as a Play-style HTTP API framework. Nothing of the `oleojs` 0.1.0 API remains.

### Added

- A central route table with typed parameters, controllers as ES modules, and actions that declare access, body and answers.
- `ruzo dev`, which reloads the app after every change, checks its types and shows errors in the browser.
- Every `ruzo` command loads `.env`, and `ruzo dev` reloads the app when it changes.
- `ruzo/filters` with `cors`, `requestId`, `accessLog` and `securityHeaders`.
- Named policies, and `ruzo routes` to list them for every route.
- `ruzo/typebox` and `ruzo/standard-schema` for schemas, `ruzo/openapi` and the `ruzo openapi` command for documents, and `ruzo/serve` for Node.js and Bun.
- `staticFiles` in `ruzo/static`.
- `cookieSession` in `ruzo/web` for signing in, which also refuses requests forged by other sites.
- `ruzo/web` with `html`, `page`, `SeeOther` and `errorPages` for server-rendered pages, `attempt` to show a form again, and `doc({ hidden: true })` to leave pages out of OpenAPI.
- `form` with `file`, `files` and `optional` in `ruzo/formats` for HTML forms and uploads.
- `stream` in `ruzo/formats` for raw bodies and answers, and `events` in the schema entry points for server-sent events.
- Extension points for filters, body formats and reply formats, including streamed bodies and answers.

### Removed

- The earlier contents of `ruzo/filters`, `ruzo/contract` and `ruzo/node`, and the benchmarks.
- Direct support for Cloudflare Workers and Deno.

### Changed

- Node.js 22.18 or later is required, because the CLI loads TypeScript files directly.

- Renamed the package to `ruzo` and the GitHub repository to `ruzo`.

## `oleojs` 0.1.0 (2026-11-03)

The first release under the earlier name, which is not on npm.

### `oleojs`

- Routing with method helpers (`get`, `post`, `put`, `patch`, `del`, `head`, `options`, `route`), `:name` parameters, and a final `*` wildcard. Parameter names are typed from patterns.
- Route groups with shared prefixes and group filters; `routesFor<Env>()` for routes declared in other modules.
- Automatic `404`, `405` with `Allow`, `400` for malformed encoding, and `HEAD` handled by `GET` routes.
- Filters as plain functions, composed with `withFilters` and `compose`; typed context keys with `contextKey`.
- A typed application environment through `router<Env>()` and `toFetch`.
- `inspectRoutes` and `withRouteCheck` for tools built on top of routes.

### `oleojs/filters`

- `cors`, `bearerAuth`, `problemDetails` (RFC 9457), `requestLogger`, and `bodyLimit`.
- `mapRequest`, `mapResponse`, and `responseHeaders`.

### `oleojs/contract`

- `contract` and `contractFor` validate path, query, header, and JSON inputs with any Standard Schema library, answering `400`, `415`, or `422` before the handler runs.
- `toOpenApi` generates OpenAPI 3.1.1 documents from the same declarations.

### `oleojs/node`

- `toNodeListener` serves an application with `node:http`, `node:https`, or `node:http2`.
- Requests are lightweight by default (`lazyRequest: false` passes native requests), and `FastResponse` is a `Response` the adapter writes directly.

### Runtimes

- Cloudflare Workers, Deno, Bun, and Node.js 22 or later, with zero runtime dependencies.
