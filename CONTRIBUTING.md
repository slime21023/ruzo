# Contributing to Ruzo

[AGENTS.md](AGENTS.md) states goals and principles. The [documentation](https://slime21023.github.io/ruzo/) describes behaviour for users; its source is `docs/`.

## Commands

| Command | Purpose |
| --- | --- |
| `bun install` | Install dev dependencies |
| `bun run check` | Lint, type checks, and tests on Node.js and Bun, in parallel |
| `bun run test:node`, `test:bun` | Runtime tests on one runtime |
| `bun run test:types` | Type tests only |
| `bun run test:package` | Build, pack, and test the package as a user would install it; needs `node` and `bun` |
| `bun run build` | Write JavaScript and declarations to `dist/` |
| `bun run docs:dev`, `docs:build` | Serve or build the documentation; the build fails on dead links |

Before a change is done, `check` passes. Also run `test:package` when exports, the build, the CLI or the example change, and `docs:build` when the documentation changes. [CI](.github/workflows/ci.yml) runs all of these, with Node.js 22, 24 and 26.

## Structure

```text
src/
  index.ts     entry `ruzo`: exports only
  core/        routes, actions, app and extension points
  schema/      entries `ruzo/typebox` and `ruzo/standard-schema`
  openapi/     entry `ruzo/openapi`
  filters/     entry `ruzo/filters`
  formats/     entry `ruzo/formats`
  web/         entry `ruzo/web`
  static/      entry `ruzo/static`
  serve/       entry `ruzo/serve`: node.ts and bun.ts
  cli/         the `ruzo` command
test/
  core/ schema/ openapi/ filters/ formats/ web/ static/ serve/ cli/ docs/   run on Node.js and Bun
  types/       what must and must not compile
  package/     the packed package, installed into a copy of the example
examples/projects/   a complete API, also used by tests and documentation
examples/notes/      web pages with forms and sign-in, also used by tests
docs/                VitePress site
  code/              the TypeScript examples of the guide and the README, by page
```

## Module boundaries

- `core` imports nothing outside `core`.
- `schema`, `openapi`, `filters`, `formats`, `web` and `static` import only `core`. `cli` may import `openapi` and `serve`.
- `serve` imports nothing else; it needs only the shape of `fetch`.
- Only `serve`, `static` and `cli` may use Node.js or Bun APIs.

oxlint enforces the imports and globals. `tsconfig.json` checks everything portable without runtime types, and `tsconfig.runtime.json` checks the rest.

## Rules

1. No runtime dependencies. TypeBox is an optional peer dependency. Dev dependencies are pinned.
2. One package. A second copy or version of the core would make its types and errors incompatible.
3. Use erasable TypeScript syntax only, and import with the `.ts` extension. Source then runs directly on both runtimes.
4. Never weaken a case in `test/types` to make a change pass.
5. `any` is for places where the compiler cannot express the relation. Say why in a comment.
6. Extension points stay sufficient: `test/core/extension-points.test.ts` uses only public exports.

## Tests

A new function that users provide gets the cases in `UNEXPECTED` of `test/core/action.test.ts`, and each mistake that must not compile gets a case in `test/types`.

Tests use Vitest, never `bun test`, and import the package by name. Test behaviour through the public API. Properties use fast-check with a fixed seed; to explore further, change the seed temporarily.

## Releasing

1. In a pull request, set `version` in `package.json` and name the `Unreleased` section of the changelog after it, with the date.
2. After merging, on a clean `main`, run `bun install --frozen-lockfile`, `bun run check` and `bun run test:package`.
3. Run `npm publish --tag beta` for a preview, or `npm publish` for a stable version. `prepack` builds `dist/`. A published version can never be replaced.
4. Tag the commit `v<version>` and push the tag.

## Examples in the documentation

`bun run typecheck` compiles every TypeScript example, so write them as files in `docs/code/<page>/` and never in the Markdown. The guide includes them with `<<< @/code/actions/policy.ts#snippet`. Only the part between `// #region snippet` and `// #endregion snippet` is shown; put what the example takes for granted, such as `routes`, before it.

GitHub cannot include files, so the README repeats those in `docs/code/readme/`. A test compares them.
