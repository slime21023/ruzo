import { Ok } from 'ruzo'
import type { Html } from 'ruzo/web'
import { createActions } from 'ruzo/typebox'

interface Services { readonly notes: { all(): readonly string[] } }
const { authenticated } = createActions<Services>()
const SignedIn = authenticated({ name: 'session', verify: () => ({}) })
declare function notesPage(notes: readonly string[]): Html

// #region snippet
import { page } from 'ruzo/web'

export const list = SignedIn
  .returns({ 200: page })
  .handle(({ services }) => Ok(notesPage(services.notes.all())))
// #endregion snippet
