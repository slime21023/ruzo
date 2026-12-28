import { Created } from 'ruzo'
import { createActions } from 'ruzo/typebox'

interface Services { readonly photos: { add(title: string, photo: File): Promise<number> } }
const Authenticated = createActions<Services>().authenticated({ name: 'user', verify: () => ({}) })

// #region snippet
import { int, json, str } from 'ruzo'
import { file, form, optional } from 'ruzo/formats'

export const upload = Authenticated
  .body(form({
    title: str,
    year: optional(int),
    photo: file({ maxBytes: 5_000_000 }),
  }))
  .returns({ 201: json })
  .handle(async ({ body, services }) =>
    Created(await services.photos.add(body.title, body.photo)))
// #endregion snippet
