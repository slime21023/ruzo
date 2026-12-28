import { Created, json } from 'ruzo'
import { Authenticated } from '../../../examples/projects/actions.ts'

// #region snippet
import type { BodyReader } from 'ruzo'

const photo: BodyReader<File> = {
  describe: () => ({
    contentType: 'multipart/form-data',
    schema: { type: 'object', properties: { photo: { type: 'string', format: 'binary' } } },
  }),
  async read(request) {
    const file = (await request.formData()).get('photo')
    return file instanceof File ? { value: file } : { issues: [{ message: 'Expected a file', path: ['photo'] }] }
  },
}

export const upload = Authenticated
  .body(photo, { maxBytes: 5_000_000 })
  .returns({ 201: json })
  .handle(({ body }) => Created({ name: body.name, size: body.size }))
// #endregion snippet
