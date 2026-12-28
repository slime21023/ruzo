# Extending

The core has three extension points. None of them needs a change in Ruzo.

## Filters

Common needs such as CORS are covered by [`ruzo/filters`](./filters). A filter wraps every request. `target` names the matched action, or is undefined when no route matched.

<<< @/code/extending/filter.ts#snippet

The route is chosen before the filters run, so a filter that changes the URL or method causes an error.

Because filters also see requests without a route, they can answer CORS preflights. They work with HTTP only and cannot give values to actions. Put shared logic that needs types into a step.

## Body readers

A `BodyReader` turns a request into a value. Forms and files are covered by [`form`](./forms); this shows what a reader of your own looks like:

<<< @/code/extending/body-reader.ts#snippet

The core checks the content type and enforces the size limit for every reader. A reader that knows its own size can set `maxBytes`. The limit in `.body(…, { maxBytes })` comes first, then the one of the reader, then `maxBodyBytes` of the app.

A reader may also hand over `request.body` as a stream. If it exceeds the limit while the handler reads it, the read fails and the client gets a 413.

## Reply writers

A `ReplyWriter` turns a value into a response body. For raw streams use the built-in [`stream`](./streaming); a writer of your own looks like this:

<<< @/code/extending/reply-writer.ts#snippet

Once a stream has started, its status can no longer change. If it fails later, `onError` receives the error with the action's name, and the connection is cut so that the client notices. If the client leaves first, the stream is cancelled.

`describe()` is what appears in OpenAPI, for readers and writers alike.

## Schema libraries

To support another schema library, pass a `Kit` to `actionsFor`. [`src/schema/standard-schema.ts`](https://github.com/slime21023/ruzo/blob/main/src/schema/standard-schema.ts) is a short example.
