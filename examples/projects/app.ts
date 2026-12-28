import { createApp } from 'ruzo'
import { accessLog, requestId, securityHeaders } from 'ruzo/filters'
import { openApiDocument } from 'ruzo/openapi'
import { routes } from './routes.ts'
import { createServices } from './services.ts'

export default createApp({
  routes,
  controllers: { projects: () => import('./controllers/projects.ts') },
  services: () => createServices([
    { id: 1, name: 'ruzo', owner: 'ann', createdAt: new Date('2026-01-01T00:00:00Z'), secret: 'hidden' },
  ]),
  filters: [
    requestId(),
    accessLog(),
    securityHeaders(),
    openApiDocument({
      path: '/openapi.json',
      enabled: process.env.OPENAPI === 'on',
      document: () => import('./openapi.json', { with: { type: 'json' } }).then((module) => module.default),
    }),
  ],
})
