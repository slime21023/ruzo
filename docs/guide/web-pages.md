# Web pages

An action can answer with a page instead of JSON. Routes, steps and policies stay the same.

```ts
import { html, page } from 'ruzo/web'

export const list = SignedIn
  .returns({ 200: page })
  .handle(({ services }) => Ok(notesPage(services.notes.all())))
```

```ts
const notesPage = (notes: readonly string[]) => html`<!doctype html>
  <title>Notes</title>
  <ul>${notes.map((note) => html`<li>${note}</li>`)}</ul>`
```

## HTML

`html` escapes every value it inserts, so text from users stays text. `page` accepts only what `html` created; returning a plain string does not compile.

- Text, numbers, other templates and lists of them can be inserted. `undefined`, `null` and `false` show nothing, so `${error && html`…`}` works.
- Attribute values need quotes: `title="${title}"`. For attributes without a value, insert a template: `${done && html`checked`}`.
- Values cannot go into `<script>`, `<style>`, comments, `srcdoc` or attributes such as `onclick`, because escaping does not make them safe there. Put data into an attribute such as `data-id="${id}"` and read it in your script.

::: warning
A link from a user can start with `javascript:`. Check that it begins with `https://` before you use it in `href`.
:::

To use a template engine or JSX, pass its output to `raw(markup)`. This says that the markup is already safe.

Link to other pages with the route table: `href="${routes.notes.show({ id }).url}"`.

## Forms

By itself, `form` answers wrong fields with a 422 for API clients. Wrap it in `attempt` to show the form again:

```ts
import { attempt, form } from 'ruzo/formats'
import { SeeOther, page } from 'ruzo/web'

export const create = SignedIn
  .body(attempt(form({ text: str, count: int })))
  .returns({ 303: empty, 422: page })
  .handle(({ body, services }) => {
    if (!body.ok) return reply(422, newNotePage(body.texts, body.errors))
    services.notes.add(body.value)
    return SeeOther(routes.notes.list())
  })
```

`body.errors` has a message for each wrong field, and `body.texts` what the user typed. `body.value` exists only after you checked `body.ok`.

`SeeOther(route)` sends the browser to a page after the form was handled. Reloading that page does not send the form again. See [Forms and uploads](./forms) for the fields.

## Signing in

`cookieSession` keeps who is signed in in a signed cookie. Create it with the services, so that the CLI does not need the secret:

```ts
import { cookieSession } from 'ruzo/web'

export const createServices = () => ({
  session: cookieSession<{ userId: string }>({
    secret: process.env.SESSION_SECRET ?? '',
    maxAge: 60 * 60 * 24,
  }),
})
```

```ts
export const SignedIn = authenticated({
  name: 'session',
  verify: ({ request, services }) => services.session.read(request),
})
```

`write` and `clear` give headers for the answer:

```ts
SeeOther(routes.notes.list(), { headers: await services.session.write(request, { userId }) })
SeeOther(routes.auth.form(), { headers: services.session.clear() })
```

| Property | Meaning |
| --- | --- |
| Signed, not encrypted | The user can read the session but not change it. Keep secrets out of it. |
| At most 4 KB | A larger session is an error. |
| Expires after `maxAge` seconds | Write it again to extend it. |
| Cannot be revoked | Signing out removes the cookie, but a copy stays valid until it expires. If that matters, keep only an id in the session and look it up in `verify`. |

`secret` must have at least 32 characters; create one with `openssl rand -base64 32`. To replace it, pass `[newSecret, oldSecret]` until the old sessions have expired. When you change the shape of the session, also change its `name`, so that old cookies are ignored.

The cookie is `Secure`. Chromium also accepts it on `http://localhost`, but other browsers may need HTTPS during development.

### Forged requests

A browser sends cookies even when another site submits a form to yours. `read` and `write` therefore answer 403 when a `POST` or another changing request comes from a different origin. You need no tokens and no filter.

This relies on `GET` never changing anything, so use `POST` also for signing out. It covers only actions that use the session. Behind a proxy, pass on the original `Host` header, because older browsers are recognized by comparing it with `Origin`.

## Error pages

Ruzo answers errors such as 404 with JSON. `errorPages` shows them as pages to browsers, while API clients still get JSON:

```ts
import { SeeOther, errorPages, html } from 'ruzo/web'

filters: [
  errorPages(({ status }) =>
    status === 401 ? SeeOther(routes.auth.form()) : html`<h1>Error ${status}</h1>`),
]
```

A browser is recognized by an `accept` header with `text/html`. Answers that an action declared itself are not replaced.

## Static files

`staticFiles` serves a folder, for example with style sheets and images. It uses the file system and therefore has its own entry point, for Node.js and Bun:

```ts
import { staticFiles } from 'ruzo/static'

filters: [
  staticFiles({ at: '/assets', from: new URL('./public/', import.meta.url) }),
]
```

Everything in the folder is public, except files whose name starts with a dot. Links that lead out of the folder and lists of a folder are answered with 404. The folder must exist when the app is created.

Browsers keep the files but ask each time whether they changed. If the names contain a hash, let browsers keep them for good with `cacheControl: 'public, max-age=31536000, immutable'`.

Parts of a file cannot be requested, so jumping within a video may not work. For many or large files use a CDN.

## OpenAPI

Pages do not belong in the API document. Leave them out with `hidden`, once for all pages:

```ts
export const Page = Public.doc({ hidden: true })
```

`ruzo routes` still lists them.

## Example

[`examples/notes`](https://github.com/slime21023/ruzo/tree/main/examples/notes) puts all of this together.
