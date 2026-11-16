# Design decisions

These records explain current choices and when to revisit them. They describe observable limits; tests and benchmarks must support any claims about correctness or performance.

## 1. Keep lazy Node requests enabled by default

**Problem.** Node HTTP messages need adaptation to the Fetch entry point. Constructing native Web objects introduces work even when a handler reads only a few fields.

**Choice.** Keep `lazyRequest: true` as the existing default. Keep `lazyRequest: false` for applications that need native Request operations, and keep FastResponse an explicit Node-only import.

**Reason.** Preserve the adapter's existing compatibility behavior and its deferred-construction optimization. This decision does not establish a measured throughput advantage or claim full native equivalence.

**Cost.** The stand-in passes `instanceof Request` but lacks native internal slots. `new Request(request, init)`, `fetch(request)`, and native methods called with it as `this` can fail. `request.clone()` produces a native Request before body consumption; cloning a stream can buffer data for an unread branch. Prefer `lazyRequest: false` when native identity is required throughout the application. See the [Node guide](/runtimes/#node-js).

**Verification.** Node tests cover lazy and native modes, body reads, normalization, cloning, and documented limitations. The benchmark suite has native, lazy, and FastResponse configurations; record versions, workload, and results before asserting a performance benefit.

**Revisit when.** Native interoperability problems become common, Node changes its Request behavior, or measured savings no longer justify the limits. A default change needs compatibility notes and tests.

## 2. Buffer accepted bodies in bodyLimit

**Problem.** Enforce a byte limit without trusting Content-Length, across runtimes with different support for constructing streaming Requests.

**Choice.** Count incoming bytes, cancel on overflow, and construct a new Request from the accepted buffered bytes.

**Reason.** The handler receives an ordinary consumable body only after the size check succeeds, using portable Request construction.

**Cost.** The handler cannot process an upload incrementally. Chunks, their combined buffer, and subsequent copies can coexist. Concurrent requests multiply memory use, so `maxBytes` is not a total memory budget. The documented header transformation buffers again to remain portable; it is intended for small, bounded bodies.

**Verification.** Portable tests cover the exact limit, overflow, bytes, cancellation, and downstream behavior. Node integration tests check real HTTP requests in both adapter modes.

**Revisit when.** Applications require streaming with size enforcement and a portable implementation can preserve cancellation, backpressure, and error behavior. Until then, keep streaming routes outside this filter.

## 3. Validate full routes at construction and keep error policy explicit

**Problem.** Groups supply prefixes and parameters that partial route definitions cannot validate alone. Applications also need control over how unexpected errors are reported.

**Choice.** Validate complete routes through `router()` and `inspectRoutes()`. Keep error conversion in the optional `problemDetails` filter.

**Reason.** Extensions and routing share definition checks. Errors in configuration appear before request handling. Applications compose HTTP policies without a mandatory global error format.

**Cost.** Creating a partial route does not prove the full route is valid. Filter placement determines which errors are caught; later streaming failures remain with the host. Group filters see only matched routes.

**Verification.** Route, inspection, contract, and filter integration tests exercise invalid definitions, grouping, routing misses, and error propagation.

**Revisit when.** New public composition mechanisms make construction-time validation incomplete or introduce an error boundary that cannot be expressed by the existing filters.
