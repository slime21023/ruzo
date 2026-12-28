import { str } from 'ruzo'
import type { Param } from 'ruzo'
import { createActions } from 'ruzo/typebox'
import type { Services } from './services.ts'

const { Public, authenticated } = createActions<Services>()

export const Page = Public.doc({ hidden: true })
export const SignedIn = authenticated({
  name: 'session',
  verify: ({ request, services }) => services.session.read(request),
}).doc({ hidden: true })

/** Text with something in it; `str` also accepts blank text. */
export const someText: Param<string> = {
  ...str,
  parse: (raw) => raw.trim() || undefined,
  expected: 'some text',
}
