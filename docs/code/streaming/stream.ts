import { Ok } from 'ruzo'
import { createActions } from 'ruzo/typebox'

interface Services { rowsAsCsv(): AsyncIterable<string> }
const { Public } = createActions<Services>()

// #region snippet
import { stream } from 'ruzo/formats'

export const report = Public
  .returns({ 200: stream('text/csv') })
  .handle(({ services }) => Ok(services.rowsAsCsv(), {
    headers: { 'content-disposition': 'attachment; filename="report.csv"' },
  }))
// #endregion snippet
