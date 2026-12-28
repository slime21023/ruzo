import type { Services } from '../../../examples/projects/services.ts'

// #region snippet
import { Created, json } from 'ruzo'
import { z } from 'zod'
import { createActions } from 'ruzo/standard-schema'

export const { Public } = createActions<Services>()

export const create = Public
  .body(z.object({ name: z.string().min(1) }))
  .returns({ 201: json })
  .handle(({ body }) => Created(body.name))
// #endregion snippet
