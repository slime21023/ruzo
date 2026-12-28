import { policy } from 'ruzo'
import type { User } from '../../../examples/projects/actions.ts'
import type { Project } from '../../../examples/projects/services.ts'

// #region snippet
export const isOwner = policy('project.owner',
  ({ user, project }: { user: User; project: Project }) => project.owner === user.name)
// #endregion snippet
