import { createApp } from 'ruzo'
import { routes } from './routes.ts'
import { createServices } from './services.ts'

const services = createServices([
  { id: 1, name: 'ruzo', owner: 'ann', createdAt: new Date('2026-01-01T00:00:00Z'), secret: 'hidden' },
])

export default createApp({
  routes,
  controllers: { projects: () => import('./controllers/projects.ts') },
  services: () => services,
})
