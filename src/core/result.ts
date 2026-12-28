// A symbol rather than a class: spreading a Result keeps it, and a hand-written object cannot pass for one.
const RESULT: unique symbol = Symbol.for('ruzo.result') as never

export type HeaderPair = readonly [name: string, value: string]

/** An HTTP answer as plain data. Create one with `Ok`, `NotFound` or `reply`. */
export interface Result<S extends number = number, B = unknown> {
  readonly [RESULT]: true
  readonly status: S
  readonly body: B
  /** Pairs, so that a name such as `set-cookie` can appear more than once. */
  readonly headers: readonly HeaderPair[]
}

export const reply = <const S extends number, B>(status: S, body: B): Result<S, B> =>
  ({ [RESULT]: true, status, body, headers: [] })

export const Ok = <B>(body: B): Result<200, B> => reply(200, body)
export const Created = <B>(body: B): Result<201, B> => reply(201, body)
export const Accepted = <B>(body: B): Result<202, B> => reply(202, body)
export const NoContent = (): Result<204, undefined> => reply(204, undefined)
export const BadRequest = <B>(body: B): Result<400, B> => reply(400, body)
export const Forbidden = <B>(body: B): Result<403, B> => reply(403, body)
export const NotFound = <B>(body: B): Result<404, B> => reply(404, body)
export const Conflict = <B>(body: B): Result<409, B> => reply(409, body)

/** Adds headers after any the result already has. */
export const withHeaders = <S extends number, B>(result: Result<S, B>, ...headers: HeaderPair[]): Result<S, B> =>
  ({ ...result, headers: [...result.headers, ...headers] })

export const isResult = (value: unknown): value is Result =>
  typeof value === 'object' && value !== null && RESULT in value
