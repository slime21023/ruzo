import type { Issue } from './media.ts'

/**
 * An answer an action gives on the framework's behalf, so handlers never have to declare it.
 * Code that a step calls, such as reading a session, can throw one.
 */
export class Refusal {
  /** 401 not signed in, 403 a policy said no, 413 body too large, 415 wrong content type, 422 invalid body. */
  readonly status: 401 | 403 | 413 | 415 | 422
  readonly errors: readonly Issue[] | undefined

  constructor(status: Refusal['status'], errors?: readonly Issue[]) {
    this.status = status
    this.errors = errors
  }
}
