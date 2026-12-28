# OpenAPI

The CLI writes an OpenAPI 3.1 document from your routes and actions. The app only decides whether to serve that file.

## Write the document

<<< @/../examples/projects/openapi.config.ts

```sh
ruzo openapi                    # writes openapi.json
ruzo openapi --out api.json
ruzo openapi --check            # exits with 1 when the file is out of date
```

The CLI loads every controller but never creates services, so it needs no database.

Node.js can load TypeScript files directly, but not `enum`, decorators or `paths` from `tsconfig.json`. If your code uses them, build it first and pass the built config: `ruzo openapi dist/openapi.config.js`.

## Serve it

<<< @/../examples/projects/app.ts

`openApiDocument` is a [filter](./extending#filters). Filters listed before it, such as a log or CORS, also apply to the document.

`enabled` has no default. It can also be a function of the request, for example to let only internal users in. While it is off, the path is answered like any unknown one and the document is not loaded.

## Commit it or not

Both work, and the choice is yours.

| Approach | Advantage | Cost |
| --- | --- | --- |
| Commit the file, run `--check` in CI | API changes show up in reviews | CI fails when someone forgets to update it |
| Write it while building | No generated file in the repository | API changes are not visible in reviews. Run `ruzo openapi` before type checking, because `app.ts` imports the file |
| `document: () => import('./openapi.config.ts').then(({ default: config }) => openapi(config))` | Always current | Production loads the generator and every controller |

## What it contains

- `operationId` is the action, such as `projects.show`, and the controller is its tag.
- A TypeBox schema with an `$id` becomes a shared component. Others are written in place.
- The statuses that Ruzo answers with (400, 401, 403, 413, 415, 422) are added where they apply.
- Schemas that use `$ref`, including recursive ones, are not supported yet.
