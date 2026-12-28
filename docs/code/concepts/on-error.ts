import { createApp } from 'ruzo'
import * as projects from '../../../examples/projects/controllers/projects.ts'
import { routes } from '../../../examples/projects/routes.ts'
import { createServices } from '../../../examples/projects/services.ts'

const controllers = { projects }
const services = () => createServices()
declare const logger: { error(entry: object): void }

// #region snippet
createApp({
  routes,
  controllers,
  services,
  onError: (error, { request, target }) => logger.error({ error, url: request.url, action: target?.name }),
})
// #endregion snippet
