// main.ts
import { createApp } from 'ruzo'
import { serve } from 'ruzo/serve'
import { routes } from './routes.ts'
import { createServices } from './services.ts'

const app = createApp({
  routes,
  controllers: { projects: () => import('./controllers/projects.ts') },
  services: () => createServices(),
})
await serve(app, { port: 3000 })
