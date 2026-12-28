# Development

`ruzo dev` serves your app while you work on it. It loads the app again after every change and checks its types, and the browser shows what is wrong when the app cannot run.

```sh
npx ruzo dev                  # app.ts on http://localhost:3000
npx ruzo dev src/server/app.ts
npx ruzo dev --port 4000      # defaults to PORT, then 3000
npx ruzo dev --project tsconfig.app.json
npx ruzo dev --no-typecheck
```

Without a path it looks for `app.ts` and `app.js`, first in the current directory and then in `src`. The file must `export default createApp(...)`.

To develop on Bun, run `bunx --bun ruzo dev`. The first line of the output names the runtime.

## main.ts does not run

`ruzo dev` loads the app itself, as `ruzo openapi` does. A start-up file such as `main.ts` is only for production, so put set-up that you also need during development into `app.ts` or `services`.

## When the app cannot run

While the app runs, every answer comes from the app, exactly as in production. `ruzo dev` answers only when:

- the app fails to load, for example because a route has no action,
- `services` fails,
- the app stopped because of an uncaught error,
- or a type check fails.

Browsers get a page with the reason and the source line, which reloads by itself after the next change. Other clients get the same as `application/problem+json` with status 500. The server listens on `localhost` only.

An exception in an action does not stop the app. It is answered with the app's own 500, and the terminal shows the error.

## Type checks

`ruzo dev` runs the `tsc` of your project with your `tsconfig.json`. Every error in it counts, also in tests. To leave files out, pass another configuration with `--project`. Projects without TypeScript need `--no-typecheck`.

## Settings in .env

Every `ruzo` command loads `.env` from the current directory. Variables that are already set win, so `PORT=4000 npx ruzo dev` works as expected. A change of `.env` reloads the app, but a new `PORT` for `ruzo dev` itself needs a restart.

In production, `main.ts` runs without the CLI. Ask Node.js to load the file, or set the variables on the server:

```sh
node --env-file-if-exists=.env main.ts   # Bun loads .env by itself
```

Node.js reads only `.env`. Bun also reads files such as `.env.local`, and replaces `$NAME` in values. Use neither if your app runs on both.

Keep `.env` out of version control when it holds secrets.

## What causes a reload

Changes to `.env`, and to `.ts`, `.js` and `.json` files below the current directory, including `.mts`, `.cts`, `.mjs` and `.cjs`. `node_modules`, `dist`, `coverage` and names that start with a dot are ignored. The terminal shows which file changed.

- Every reload starts a new process, so data kept in memory is lost.
- Requests wait during a reload and are then answered by the new code. A `GET` that a reload cuts off runs again; other methods are answered with 502.
- Some drives send no notifications, such as Windows drives in WSL. There, `ruzo dev` finds a change at the next request rather than when you save. Windows drives are also much slower in WSL, so keep the project in the Linux file system.
- Files outside the current directory, such as other packages of a monorepo, are not watched.
