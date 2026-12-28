# Streaming

## Server-sent events

`events(schema)` declares a stream of events. The action returns an async generator, and the `data` of every event is checked against the schema like any other answer:

```ts
import { events } from 'ruzo/typebox' // or 'ruzo/standard-schema'

export const progress = Authenticated
  .params<{ id: number }>()
  .returns({ 200: events(Progress) })
  .handle(({ params, services, request }) =>
    Ok(services.jobs.watch(params.id, request.signal)))
```

```ts
async function* watch(id: number, signal: AbortSignal) {
  const updates = subscribe(id)
  signal.addEventListener('abort', () => updates.close())
  try {
    for await (const progress of updates) yield { data: progress, id: String(progress.step) }
  } finally {
    updates.close()
  }
}
```

An event may also have an `event` name and an `id`. Browsers send the last id in the `last-event-id` header when they reconnect.

When nothing happens for 15 seconds, a comment is sent so that proxies keep the connection. Change this with `events(schema, { keepAliveMs })`.

The browser's `EventSource` cannot send an `authorization` header. Use a cookie, or read the stream with `fetch`.

Some proxies collect answers before passing them on. For nginx, add the header `x-accel-buffering: no` to the Result.

## Raw content

`stream(contentType)` sends text and bytes from an async generator, or a web `ReadableStream`:

```ts
import { stream } from 'ruzo/formats'

export const report = Public
  .returns({ 200: stream('text/csv') })
  .handle(({ services }) => Ok(services.rowsAsCsv(), {
    headers: { 'content-disposition': 'attachment; filename="report.csv"' },
  }))
```

The next piece is produced only when the client has room for it.

## Large uploads

As a body, the same `stream` gives the handler a `ReadableStream`, so a large file never has to fit into memory:

```ts
export const importVideo = Authenticated
  .body(stream('video/*'), { maxBytes: 2_000_000_000 })
  .returns({ 201: json })
  .handle(async ({ body, services }) => Created(await services.storage.save(body)))
```

Reading fails once the body exceeds the limit, and the client gets a 413. Remove what was stored until then, for example in a `catch`.

## When something goes wrong

| Situation | What happens |
| --- | --- |
| The client leaves | `request.signal` is aborted, and the generator ends at its `yield` and runs `finally` |
| The generator throws, or an event does not fit | `onError` receives the error with the action's name, and the connection is cut |

The status was sent before the first piece, so it cannot become a 500. The cut connection tells the client that the content is incomplete.

A generator that is waiting for something else, such as the next message, cannot end until that arrives. Pass `request.signal` on, as in the first example, to stop waiting.
