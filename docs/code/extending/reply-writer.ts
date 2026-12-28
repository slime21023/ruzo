import { Ok } from 'ruzo'
import { Public } from '../../../examples/projects/actions.ts'

declare function rowsAsStream(): ReadableStream<Uint8Array>

// #region snippet
import type { ReplyWriter } from 'ruzo'

const csv: ReplyWriter<ReadableStream<Uint8Array>> = {
  describe: () => ({ contentType: 'text/csv', schema: { type: 'string' } }),
  write: (value) => ({ value }),
}

export const report = Public
  .returns({ 200: csv })
  .handle(() => Ok(rowsAsStream()))
// #endregion snippet
