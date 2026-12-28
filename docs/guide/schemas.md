# Schemas

The entry point you import `createActions` from decides which schema library an app uses.

| Library | Import |
| --- | --- |
| [TypeBox](https://github.com/sinclairzx81/typebox) 1.4 or later | `ruzo/typebox` |
| Zod and other [Standard Schema](https://standardschema.dev) libraries | `ruzo/standard-schema` |

For OpenAPI, a Standard Schema library must also be able to describe its schemas as JSON Schema. Zod 4 can.

## TypeBox

One definition serves both directions. With a codec, handlers work with a `Date` while the network carries text:

<<< @/../examples/projects/schemas.ts

| Situation | Result |
| --- | --- |
| Undeclared fields | Removed |
| Undeclared fields, and the schema has `additionalProperties: false` | 422 for a body, 500 for an answer |
| `"5"` where a number is expected | 422; nothing is converted |

TypeBox ignores a `format` it does not know, so a misspelt one checks nothing.

The older `@sinclair/typebox` 0.x is not supported.

## Zod

<<< @/code/schemas/zod.ts#snippet

A transform runs in one direction only, so an answer goes through the schema as the input of its transforms.
