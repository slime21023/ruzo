# Getting started

Ruzo needs Node.js 22.18 or later, or Bun 1.4 or later. It is published as ES modules only.

```sh
npm install ruzo typebox
```

This page builds a small projects API. The complete code is in [`examples/projects`](https://github.com/slime21023/ruzo/tree/main/examples/projects).

## 1. List the routes

<<< @/../examples/projects/routes.ts

`params` gives the types of the path parameters; those you leave out are strings. `query` lists the query parameters, which are always optional. An action receives both together as `params`, so their names must differ.

## 2. Describe the data

<<< @/../examples/projects/schemas.ts

## 3. Set up actions

`createActions<Services>()` creates the starting points for every action. Import it from the entry point of your [schema library](./schemas).

<<< @/../examples/projects/actions.ts

## 4. Write a controller

A controller is an ES module. Each export with the name of a route is its action.

<<< @/../examples/projects/controllers/projects.ts

## 5. Put the app together

<<< @/../examples/projects/app.ts

`services` runs once, before the server accepts connections. The filter serves the [OpenAPI document](./openapi) and can be left out.

Keep this file free of side effects, such as starting a server: the CLI imports it.

## 6. Run it

```sh
npx ruzo dev
```

This serves the app on `http://localhost:3000`, loads it again after every change and shows errors in the browser. See [Development](./development).

## 7. Start a server in production

```ts
// main.ts
import { serve } from 'ruzo/serve'
import app from './app.ts'

const server = await serve(app, { port: 3000 })
process.once('SIGTERM', () => void server.close())
```

```sh
node main.ts   # or: bun main.ts
```

## Testing

An app is a function from `Request` to `Response`, so tests need no server. The route table builds the URLs:

```ts
const { method, url } = routes.projects.show({ id: 1 })
const response = await app.fetch(new Request(`http://test${url}`, { method }))
```
