import { Created } from 'ruzo'
import { Authenticated, canCreate } from '../../../examples/projects/actions.ts'
import { NewProject, Project } from '../../../examples/projects/schemas.ts'

// #region snippet
export const create = Authenticated
  .authorize(canCreate)
  .body(NewProject)
  .returns({ 201: Project })
  .handle(({ user, body, services }) =>
    Created(services.projects.add(body.name, user.name)))
// #endregion snippet
