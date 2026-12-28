import { SeeOther } from 'ruzo/web'
import { routes } from '../../../examples/notes/routes.ts'
import { createServices } from './session.ts'

const services = createServices()
declare const request: Request
declare const userId: string

// #region snippet
SeeOther(routes.notes.list(), { headers: await services.session.write(request, { userId }) })
SeeOther(routes.auth.show(), { headers: services.session.clear() })
// #endregion snippet
