import { Ok, json } from 'ruzo'
import { Public } from '../../../examples/projects/actions.ts'

// #region snippet
Public
  .params<{ id: number; page?: number }>()
  .returns({ 200: json })
  .handle(({ params }) => Ok([params.id, params.page]))
// #endregion snippet
