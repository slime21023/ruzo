import { createApp } from 'ruzo'
import * as auth from '../../../examples/notes/controllers/auth.ts'
import * as notes from '../../../examples/notes/controllers/notes.ts'
import { routes } from '../../../examples/notes/routes.ts'
import { createServices } from '../../../examples/notes/services.ts'

const controllers = { auth, notes }
const services = () => createServices('')

// #region snippet
import { staticFiles } from 'ruzo/static'

export default createApp({
  routes,
  controllers,
  services,
  filters: [
    staticFiles({ at: '/assets', from: new URL('./public/', import.meta.url) }),
  ],
})
// #endregion snippet
