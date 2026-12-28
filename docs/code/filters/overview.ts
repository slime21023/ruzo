import { createApp } from 'ruzo'
import * as projects from '../../../examples/projects/controllers/projects.ts'
import { routes } from '../../../examples/projects/routes.ts'
import { createServices } from '../../../examples/projects/services.ts'

const controllers = { projects }
const services = () => createServices()

// #region snippet
import { accessLog, cors, requestId, securityHeaders } from 'ruzo/filters'

export default createApp({
  routes,
  controllers,
  services,
  filters: [
    requestId(),
    accessLog(),
    securityHeaders(),
    cors({ origins: ['https://app.example'] }),
  ],
})
// #endregion snippet
