import { createApp } from 'ruzo'
import * as projects from '../../../examples/projects/controllers/projects.ts'
import { routes } from '../../../examples/projects/routes.ts'
import { createServices } from '../../../examples/projects/services.ts'

const controllers = { projects }
const services = () => createServices()

// #region snippet
import type { Filter } from 'ruzo'

const log: Filter = async (request, next, target) => {
  const response = await next(request)
  console.log(request.method, target?.name ?? '-', response.status)
  return response
}

export default createApp({ routes, controllers, services, filters: [log] })
// #endregion snippet
