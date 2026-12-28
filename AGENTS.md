# Ruzo

Ruzo is a Play-style framework for HTTP APIs and server-rendered pages in TypeScript, published as `ruzo`. Its goal is to make such services easy to write, review and maintain.

## Core goals

- Focus on the server: HTTP APIs first, and pages rendered from the same routes and actions. Ruzo offers no browser client, template engine or bundler.
- Support Node.js and Bun. The core uses only WinterTC (ECMA-429) web APIs, so other conforming runtimes can call it; Workers and Deno are not supported directly.
- Let the compiler catch mismatches between routes, controllers, services and answers.
- Make it easy to see every URL, and who may call it.
- Keep the core free of runtime dependencies.

## Architectural principles

- Six concepts carry the design: Param, Route, Result, Action, Controller and App. Add to them only when an extension point cannot do the job.
- Routes and actions do not know each other. They meet only in `createApp()`.
- Actions declare and enforce access, bodies and answers. The route table holds only methods, URLs and parameters.
- Controllers are ES modules. They receive services and never import connections.
- Undeclared fields never leave the server when a schema is given.
- New formats and cross-cutting behaviour use `BodyReader`, `ReplyWriter` and `Filter` rather than changes to the core.

## Avoiding misleading designs

Report a mistake as early as possible, and stop when unsure. Never go on silently. Review every new API against these rules:

1. **Accept only known values.** Every function a user provides has a few answers with a clear meaning. Anything else is an error, never a yes.
2. **Names must match and be unique.** A name that is used must be provided, also when it is optional. A provided name never replaces an existing one.
3. **The place shows when code runs.** Options of `createApp` run once, filters for every request, and steps for every request of their action.
4. **Check as early as possible:** while compiling, when an action or app is created, before `serve` accepts connections, and only then during a request. Types can be bypassed, so rules that affect security are also checked at run time.
5. **Errors say where and what was expected.** Developers see the action and step. Clients see the expected format, but never the details of a 500.

Do not replace an error with a warning, and do not behave differently in development and production.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the structure, module boundaries and checks.
