import { createActions } from 'ruzo/typebox'
import type { createServices } from './session.ts'

const { authenticated } = createActions<ReturnType<typeof createServices>>()

// #region snippet
export const SignedIn = authenticated({
  name: 'session',
  verify: ({ request, services }) => services.session.read(request),
})
// #endregion snippet
