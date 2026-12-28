import { Ok } from 'ruzo'
import type { ServerEvent } from 'ruzo'
import Type from 'typebox'
import { createActions } from 'ruzo/typebox'

const Progress = Type.Object({ step: Type.Integer() })
interface Services {
  readonly jobs: { watch(id: number, signal: AbortSignal): AsyncIterable<ServerEvent<{ step: number }>> }
}
const Authenticated = createActions<Services>().authenticated({ name: 'user', verify: () => ({}) })

// #region snippet
import { events } from 'ruzo/typebox' // or 'ruzo/standard-schema'

export const progress = Authenticated
  .params<{ id: number }>()
  .returns({ 200: events(Progress) })
  .handle(({ params, services, request }) =>
    Ok(services.jobs.watch(params.id, request.signal)))
// #endregion snippet
