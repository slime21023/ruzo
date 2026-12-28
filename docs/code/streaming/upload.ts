import { Created, json } from 'ruzo'
import { stream } from 'ruzo/formats'
import { createActions } from 'ruzo/typebox'

interface Services { readonly storage: { save(content: ReadableStream<Uint8Array>): Promise<number> } }
const Authenticated = createActions<Services>().authenticated({ name: 'user', verify: () => ({}) })

// #region snippet
export const importVideo = Authenticated
  .body(stream('video/*'), { maxBytes: 2_000_000_000 })
  .returns({ 201: json })
  .handle(async ({ body, services }) => Created(await services.storage.save(body)))
// #endregion snippet
