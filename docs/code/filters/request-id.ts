import { Public } from '../../../examples/projects/actions.ts'

// #region snippet
const Traced = Public.load(({ request }) => ({ requestId: request.headers.get('x-request-id') }))
// #endregion snippet

export { Traced }
