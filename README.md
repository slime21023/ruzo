# Ruzo

Ruzo is a framework for HTTP APIs and server-rendered pages in TypeScript, in the style of [Play](https://www.playframework.com): a central route table, controllers that are plain ES modules, and actions that declare what they accept and answer. It runs on Node.js and Bun.

**Documentation: https://slime21023.github.io/ruzo/**

> Ruzo is a preview: every release may contain breaking changes. Install it with `npm install ruzo@beta`.

## A quick look

```ts
// routes.ts
import { GET, int } from 'ruzo'

export const routes = {
  projects: {
    show: GET('/projects/:id', { params: { id: int } }),
  },
}
```

```ts
// controllers/projects.ts
import { NotFound, Ok } from 'ruzo'
import { Public } from '../actions.ts'
import { Message, Project } from '../schemas.ts'

export const show = Public
  .params<{ id: number }>()
  .returns({ 200: Project, 404: Message })
  .handle(({ params, services }) => {
    const project = services.projects.find(params.id)
    return project ? Ok(project) : NotFound({ message: 'No such project' })
  })
```

```ts
// main.ts
import { createApp } from 'ruzo'
import { serve } from 'ruzo/serve'
import { routes } from './routes.ts'
import { createServices } from './services.ts'

const app = createApp({
  routes,
  controllers: { projects: () => import('./controllers/projects.ts') },
  services: () => createServices(),
})
await serve(app, { port: 3000 })
```

A missing action, a parameter of the wrong type or an undeclared answer does not compile. [`examples/projects`](examples/projects) is a complete API with authentication, policies and OpenAPI. [`examples/notes`](examples/notes) serves pages with forms and sign-in.

## Entry points

| Import | Contents |
| --- | --- |
| `ruzo` | Routes, results, policies, the app and its extension points |
| `ruzo/typebox` | Actions with TypeBox schemas |
| `ruzo/standard-schema` | Actions with Zod and other Standard Schema libraries |
| `ruzo/openapi` | Creating and serving an OpenAPI document |
| `ruzo/filters` | CORS, request ids, access log and security headers |
| `ruzo/formats` | Forms, file uploads and raw streams |
| `ruzo/web` | HTML pages, redirects, error pages and cookie sessions |
| `ruzo/static` | Files such as style sheets, on Node.js and Bun |
| `ruzo/serve` | Servers for Node.js and Bun |

The `ruzo` command serves an app during development (`ruzo dev`), writes the OpenAPI document (`ruzo openapi`) and lists routes with their policies (`ruzo routes`).

## Development

```sh
bun install
bun run check      # lint, types and tests on Node.js and Bun
```

[CONTRIBUTING.md](CONTRIBUTING.md) describes the structure and the rules. [AGENTS.md](AGENTS.md) records goals and principles.

## License

[MIT](LICENSE).
