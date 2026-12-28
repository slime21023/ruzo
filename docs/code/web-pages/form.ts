import { GET, empty, int, reply, str } from 'ruzo'
import type { Html } from 'ruzo/web'
import { createActions } from 'ruzo/typebox'

interface Services { readonly notes: { add(note: { text: string; count: number }): void } }
const { authenticated } = createActions<Services>()
const SignedIn = authenticated({ name: 'session', verify: () => ({}) })
const routes = { notes: { list: GET('/') } }
declare function newNotePage(texts: Record<'text' | 'count', string>, errors: { text?: string; count?: string }): Html

// #region snippet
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
// #endregion snippet
