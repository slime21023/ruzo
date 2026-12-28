import app from '../../../examples/projects/app.ts'
import { routes } from '../../../examples/projects/routes.ts'

// #region snippet
const { method, url } = routes.projects.show({ id: 1 })
const response = await app.fetch(new Request(`http://test${url}`, { method }))
// #endregion snippet

export { response }
