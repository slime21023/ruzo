// A symbol rather than a class: spreading a Result keeps it, and a hand-written object cannot pass for one.
const RESULT: unique symbol = Symbol.for('ruzo.result') as never

/** Header values by name. A list sends the header once for each value, as `set-cookie` needs. */
export type ResultHeaders = Readonly<Record<string, string | readonly string[]>>

export interface ResultOptions {
  readonly headers?: ResultHeaders
}

/** An HTTP answer as plain data. Create one with `Ok`, `NotFound` or `reply`. */
export interface Result<S extends number = number, B = unknown> {
  readonly [RESULT]: true
  readonly status: S
  readonly body: B
  readonly headers: ResultHeaders
}

export const reply = <const S extends number, B>(status: S, body: B, { headers = {} }: ResultOptions = {}): Result<S, B> =>
  ({ [RESULT]: true, status, body, headers })

export const Ok = <B>(body: B, options?: ResultOptions): Result<200, B> => reply(200, body, options)
export const Created = <B>(body: B, options?: ResultOptions): Result<201, B> => reply(201, body, options)
export const Accepted = <B>(body: B, options?: ResultOptions): Result<202, B> => reply(202, body, options)
export const NoContent = (options?: ResultOptions): Result<204, undefined> => reply(204, undefined, options)
export const BadRequest = <B>(body: B, options?: ResultOptions): Result<400, B> => reply(400, body, options)
export const Forbidden = <B>(body: B, options?: ResultOptions): Result<403, B> => reply(403, body, options)
export const NotFound = <B>(body: B, options?: ResultOptions): Result<404, B> => reply(404, body, options)
export const Conflict = <B>(body: B, options?: ResultOptions): Result<409, B> => reply(409, body, options)

export const isResult = (value: unknown): value is Result =>
  typeof value === 'object' && value !== null && RESULT in value
