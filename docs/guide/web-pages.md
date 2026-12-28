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

## OpenAPI

Pages do not belong in the API document. Leave them out with `hidden`, once for all pages:

```ts
export const Page = Public.doc({ hidden: true })
```

`ruzo routes` still lists them.
