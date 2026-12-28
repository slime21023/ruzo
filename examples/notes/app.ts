import { createApp } from 'ruzo'
import { staticFiles } from 'ruzo/static'
import { SeeOther, errorPages } from 'ruzo/web'
import { errorPage } from './pages.ts'
import { routes } from './routes.ts'
import { createServices } from './services.ts'

export default createApp({
  routes,
  controllers: {
    notes: () => import('./controllers/notes.ts'),
    auth: () => import('./controllers/auth.ts'),
  },
  services: () => createServices(process.env.SESSION_SECRET ?? ''),
  filters: [
    errorPages(({ status }) => status === 401 ? SeeOther(routes.auth.show()) : errorPage(status)),
    staticFiles({ at: '/assets', from: new URL('./public/', import.meta.url) }),
  ],
})
