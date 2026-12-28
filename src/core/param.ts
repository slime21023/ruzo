/** Turns one piece of a URL into a value and back. */
export interface Param<T> {
  /** Returns undefined when the text is not valid; the request is then answered with 400. */
  parse(raw: string): T | undefined
  format(value: T): string
  readonly jsonSchema: object
  /** Completes "Expected …" in the 400 answer, for example `an integer`. */
  readonly expected: string
}

const INTEGER = /^-?\d+$/

export const int: Param<number> = {
  parse(raw) {
    const value = Number(raw)
    return INTEGER.test(raw) && Number.isSafeInteger(value) ? value : undefined
  },
  format: String,
  jsonSchema: { type: 'integer' },
  expected: 'an integer',
}

export const str: Param<string> = {
  parse: (raw) => raw,
  format: (value) => value,
  jsonSchema: { type: 'string' },
  expected: 'text',
}
