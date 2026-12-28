import { createActions } from 'ruzo/typebox'

const { Public } = createActions<{}>()

// #region snippet
export const Page = Public.doc({ hidden: true })
// #endregion snippet
