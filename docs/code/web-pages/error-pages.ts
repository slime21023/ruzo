import { createApp } from 'ruzo'
import * as auth from '../../../examples/notes/controllers/auth.ts'
import * as notes from '../../../examples/notes/controllers/notes.ts'
import { routes } from '../../../examples/notes/routes.ts'
import { createServices } from '../../../examples/notes/services.ts'

const controllers = { auth, notes }
const services = () => createServices('')

// #region snippet
import { SeeOther, errorPages, html } from 'ruzo/web'

export default createApp({
  routes,
  controllers,
  services,
  filters: [
    errorPages(({ status }) =>
      status === 401 ? SeeOther(routes.auth.show()) : html`<h1>Error ${status}</h1>`),
  ],
})
// #endregion snippet
