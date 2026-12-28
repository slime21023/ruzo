import app from '../../../examples/projects/app.ts'

declare const request: Request

// #region snippet
const response = await app.fetch(request)
// #endregion snippet

export { response }
