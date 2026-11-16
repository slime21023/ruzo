# Changelog

All notable changes to this project are recorded here. The project follows [Semantic Versioning](https://semver.org/); while the version is `0.x`, minor versions may contain breaking changes.

## Unreleased

### Changed

- Renamed the package to `ruzo` and the GitHub repository to `ruzo`.

## 0.1.0 (2026-11-03)

First release.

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
