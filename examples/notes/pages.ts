import { html } from 'ruzo/web'
import type { HtmlValue } from 'ruzo/web'
import { routes } from './routes.ts'
import type { Note, User } from './services.ts'

const layout = (title: string, content: HtmlValue) => html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <title>${title}</title>
    <link rel="stylesheet" href="/assets/site.css">
  </head>
  <body><h1>${title}</h1>${content}</body>
</html>`

const errorMessage = (error: string | undefined) => error && html`<p class="error">${error}</p>`

export const notesPage = (user: User, notes: readonly Note[], { text = '', error }: { text?: string; error?: string | undefined } = {}) =>
  layout(`Notes of ${user.name}`, html`
    <ul>${notes.map((note) => html`
      <li>${note.text}
        <form method="post" action="${routes.notes.remove({ id: note.id }).url}"><button>Remove</button></form>
      </li>`)}
    </ul>
    <form method="post" action="${routes.notes.create().url}">
      <label>New note <input name="text" value="${text}"></label>
      <button>Add</button>
      ${errorMessage(error)}
    </form>
    <form method="post" action="${routes.auth.signOut().url}"><button>Sign out</button></form>`)

export const signInPage = (error?: string) => layout('Sign in', html`
  <form method="post">
    <label>Name <input name="name"></label>
    <button>Sign in</button>
    ${errorMessage(error)}
  </form>`)

export const errorPage = (status: number) => layout(`Error ${status}`, html`<p><a href="${routes.notes.list().url}">Back to the notes</a></p>`)
