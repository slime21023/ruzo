# Concepts

| Concept | Responsible for | Does not know |
| --- | --- | --- |
| **Param** | Turning a piece of a URL into a value and back | Routes, HTTP |
| **Route** | Method, URL and parameters; building URLs | Who implements it, who may call it |
| **Result** | Status, headers and body as plain data | How it is sent |
| **Action** | Computing a Result from parameters and services; access, body and answers | Its own URL |
| **Controller** | Keeping related actions in one ES module | Other controllers |
| **App** | Joining routes, controllers and services into `fetch` | The runtime |

Routes and actions meet only in `createApp()`. A missing action, a parameter of the wrong type or a missing service is a compile error there.

## How a request is handled

1. The route table is searched in the order written.
2. [Filters](./extending#filters) run, the first one outermost. They also see requests that match no route.
3. Path and query parameters are read. Invalid ones are answered with 400.
4. The services are created and the steps of the action run in the order written.
5. The handler returns a Result, which is checked against its declaration and sent.

## Matching

- The first route that fits wins, so write `/projects/new` before `/projects/:id`. A route that can never be reached is an error when the app is created.
- `GET` routes also answer `HEAD`.
- A path that exists with other methods is answered with 405 and an `allow` header.
- Paths are case-sensitive, and `/projects/` is not `/projects`.

## Services

`services` is called for each request that matches a route, and may be asynchronous. Actions receive its result and never import a database connection themselves. This keeps them easy to test, and lets the CLI load controllers without connecting to anything.

## Errors

Ruzo's own answers are [problem details](https://www.rfc-editor.org/rfc/rfc9457) with `title` and `status`. For 400 and 422 they also contain `errors`, with the path and message of each problem.

Anything thrown becomes a 500 that does not reveal the message. The error itself goes to `onError`, or to `console.error` if you do not set it.
