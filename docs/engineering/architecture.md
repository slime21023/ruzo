# Architecture

Ruzo composes HTTP request handling from small functions. Its goals are portability, predictable behavior, useful TypeScript inference, and a small public surface with no runtime dependencies. Application startup, shutdown, rendering, storage, and validation rules remain application responsibilities.

## Components and dependency direction

| Entry | Responsibility | Dependencies within Ruzo |
| --- | --- | --- |
| `ruzo` | Routes, groups, handlers, filter composition, context, Fetch entry | Platform-neutral core |
| `ruzo/filters` | Optional HTTP policies and transformations | Public core types and shared problem rendering |
| `ruzo/contract` | Input validation and OpenAPI generation | Public routing API and shared problem rendering |
| `ruzo/node` | Translate Node HTTP requests and responses | Portable core and Node APIs |

```text
application
  +-- optional filters / contracts --> portable core
  +-- Node adapter ------------------> portable core

portable core never imports adapters or contracts
```

A handler takes a Request and a Context and returns a Response, immediately or asynchronously. A router is a handler. A filter takes a handler and returns a handler. These shared shapes allow composition without a framework application class.

Portable code uses Web Request and Response operations. Node's default lazy request is an explicit adapter exception with [native-operation limits](/runtimes/#node-js); FastResponse is a Node-only opt-in. The application must account for these limits when reusing middleware.

## Building an application

Route helpers create immutable definitions; groups add prefixes and shared filters. `router()` uses `inspectRoutes()` to expand groups and validate complete patterns, methods, conflicts, and extension checks. It builds the lookup trie and wraps each route in its group filters once, before requests arrive.

Validating complete paths allows separately declared routes to use parameters supplied by groups. `routesFor` and `contractFor` bind environment types without creating another runtime routing mechanism. [CONTRIBUTING](https://github.com/slime21023/ruzo/blob/main/CONTRIBUTING.md#type-inference-contract) records the type mechanisms and tests that preserve this behavior.

`toFetch(handler)` exposes a `{ fetch }` entry point. This shape is a Ruzo convention modeled on Workers, rather than a Web standard. The application or hosting platform still owns the server lifecycle.

## Handling a request

```text
host / Node adapter
  -> toFetch: fresh context
  -> global filters, outermost first
  -> router: match method and path, supply parameters
  -> matched route's group filters, outer groups first
  -> handler
  <- response passes back through the filter layers
```

Filters may return early, for example for authentication failures or CORS preflights. A routing miss returns the router's 404 or 405 without invoking group filters; malformed matched parameters produce 400. Global filters can observe these responses. See [routing rules](/reference/routing) for matching precedence and HEAD behavior.

The router captures its match parameters before calling user code. Its internal reusable matching state is used synchronously; a handler can invoke the router again without replacing the first handler's context parameters.

## Context and shared values

Each fetch call receives a fresh context with empty parameters, the supplied environment, and background-task support. The router derives a context when it adds parameters. Context keys derive shallow copies to pass typed values downstream; they do not alter earlier contexts. Values such as database clients inside `env` can still be shared mutable application objects.

An outer filter retains its own context. It does not automatically see parameters or authentication values added by an inner layer. Use a group filter when route parameters are needed. Context holds data rather than response-building helpers.

## Failures and resource ownership

- Definition errors fail during application construction. Input validation failures produce explicit HTTP responses. Unexpected handler and filter errors propagate to the caller.
- `problemDetails` catches failures from the handlers and filters it wraps. It cannot catch failures from outer filters or response-body streams that fail later. The host or adapter handles those later stream failures.
- Request bodies are consumed once. A transformation must preserve the body deliberately. The [bounded transformation example](/filters/transforms) buffers it; upload streaming needs a separate path.
- `bodyLimit` counts received bytes and cancels when its limit is exceeded. Accepted chunks and the combined buffer may coexist. The limit is per request, not a process memory ceiling; concurrent requests and later body copies add memory use.
- The Node adapter handles stream backpressure and signals client disconnects. Application code should propagate signals and arrange cleanup for resources it owns. Failures after response headers have been sent cannot be replaced by a fresh error response.
- Only Workers' host execution context extends request lifetime for `waitUntil`. The fallback observes rejected promises without guaranteeing shutdown waits for background work.

## Optional policies and contracts

Authentication, CORS, logging, error formatting, and size limits are optional filters with explicit ordering. Contracts validate declared request inputs using application-provided schemas; response declarations describe the API but do not validate returned responses. A contract does not enforce authentication or a body-size limit.

See [design decisions](/engineering/decisions) for the costs accepted by these choices. [CONTRIBUTING](https://github.com/slime21023/ruzo/blob/main/CONTRIBUTING.md) defines development checks, standards boundaries, and the routing allocation budget.
