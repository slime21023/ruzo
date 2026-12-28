import { Ok, empty, reply } from 'ruzo'
import { attempt, form } from 'ruzo/formats'
import { SeeOther, page } from 'ruzo/web'
import { Page, SignedIn, someText } from '../actions.ts'
import { signInPage } from '../pages.ts'
import { routes } from '../routes.ts'

const nameForm = attempt(form({ name: someText }))

export const show = Page.returns({ 200: page }).handle(() => Ok(signInPage()))

/** Everyone may use any name here. A real application checks a password or uses an identity provider. */
export const signIn = Page
  .body(nameForm)
  .returns({ 303: empty, 422: page })
  .handle(async ({ request, body, services }) => {
    if (!body.ok) return reply(422, signInPage(body.errors.name))
    return SeeOther(routes.notes.list(), { headers: await services.session.write(request, { name: body.value.name }) })
  })

export const signOut = SignedIn
  .returns({ 303: empty })
  .handle(({ services }) => SeeOther(routes.auth.show(), { headers: services.session.clear() }))
