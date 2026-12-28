import { NoContent, Ok } from 'ruzo'

declare const project: object

// #region snippet
Ok(project, { headers: { 'cache-control': 'no-store' } })
NoContent({ headers: { 'set-cookie': ['a=1', 'b=2'] } })   // one header for each value
// #endregion snippet
