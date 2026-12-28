import { NotFound, Ok, empty, policy, reply } from 'ruzo'
import { attempt, form } from 'ruzo/formats'
import { SeeOther, page } from 'ruzo/web'
import { SignedIn, someText } from '../actions.ts'
import { errorPage, notesPage } from '../pages.ts'
import { routes } from '../routes.ts'
import type { Note, User } from '../services.ts'

const isOwner = policy('note.owner', ({ user, note }: { user: User; note: Note }) => note.owner === user.name)

export const list = SignedIn
  .returns({ 200: page })
  .handle(({ user, services }) => Ok(notesPage(user, services.notes.of(user.name))))

export const create = SignedIn
  .body(attempt(form({ text: someText })))
  .returns({ 303: empty, 422: page })
  .handle(({ user, body, services }) => {
    if (!body.ok) {
      return reply(422, notesPage(user, services.notes.of(user.name), { text: body.texts.text, error: body.errors.text }))
    }
    services.notes.add(user.name, body.value.text)
    return SeeOther(routes.notes.list())
  })

export const remove = SignedIn
  .params<{ id: number }>()
  .load(({ params, services }) => {
    const note = services.notes.find(params.id)
    return note ? { note } : NotFound(errorPage(404))
  })
  .authorize(isOwner)
  .returns({ 303: empty, 404: page })
  .handle(({ note, services }) => {
    services.notes.remove(note.id)
    return SeeOther(routes.notes.list())
  })
