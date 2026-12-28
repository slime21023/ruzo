import { empty, json } from 'ruzo'
import { Public } from '../../../examples/projects/actions.ts'
import { Message, Project } from '../../../examples/projects/schemas.ts'

// #region snippet
Public.returns({ 200: Project, 404: Message })
Public.returns({ 202: json })
Public.returns({ 204: empty })
// #endregion snippet
