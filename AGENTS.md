# Ruzo

Ruzo is a Play-style HTTP API framework for TypeScript, published as `ruzo`. Its goal is to make HTTP API services easy to write, review and maintain.

## Core goals

- Focus on HTTP API services. Ruzo offers no browser client and no page rendering.
- Support Node.js and Bun. The core uses only WinterTC (ECMA-429) web APIs, so other conforming runtimes can call it; Workers and Deno are not supported directly.
- Let the compiler catch mismatches between routes, controllers, services and answers.
- Make it easy to see every URL, and who may call it.
- Keep the core free of runtime dependencies.

## Architectural principles

- Six concepts carry the design: Param, Route, Result, Action, Controller and App. Add to them only when an extension point cannot do the job.
- Routes and actions do not know each other. They meet only in `createApp()`.
- Actions declare and enforce access, bodies and answers. The route table holds only methods, URLs and parameters.
- Controllers are ES modules. They receive services and never import connections.
- Fail closed: unexpected values from a step or policy never count as a yes, and undeclared fields never leave the server when a schema is given.
- New formats and cross-cutting behaviour use `BodyReader`, `ReplyWriter` and `Filter` rather than changes to the core.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the structure, module boundaries and checks.
