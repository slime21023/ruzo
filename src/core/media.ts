/** Why a value was not accepted. */
export interface Issue {
  readonly message: string
  readonly path?: readonly string[]
}
export type Checked<T> =
  | { readonly value: T; readonly issues?: undefined }
  | { readonly issues: readonly Issue[] }

/** What a body looks like on the network. Used for content types and OpenAPI. */
export interface Media {
  readonly contentType: string
  readonly schema: object
}

/** Extension point: turns a request into a value. JSON is the built-in reader. */
export interface BodyReader<out T> {
  /** Requests with another content type are answered with 415. The type may be a range such as `image/*`. */
  describe(): Media
  read(request: Request): Promise<Checked<T>>
}

/** Extension point: turns a value into a response body. JSON and "no content" are the built-in writers. */
export interface ReplyWriter<in T> {
  /** Returns undefined for an answer without content. */
  describe(): Media | undefined
  write(value: T): Checked<BodyInit | null> | Promise<Checked<BodyInit | null>>
}

/** Checks a JSON value in one direction and describes its wire format. */
export interface JsonCodec {
  run(value: unknown): Checked<unknown> | Promise<Checked<unknown>>
  jsonSchema(): object
}

const JSON_TYPE = 'application/json'

export const jsonReader = (codec: JsonCodec): BodyReader<unknown> => ({
  describe: () => ({ contentType: JSON_TYPE, schema: codec.jsonSchema() }),
  async read(request) {
    const text = await request.text()
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      return { issues: [{ message: 'Invalid JSON' }] }
    }
    return codec.run(value)
  },
})

export const jsonWriter = (codec: JsonCodec): ReplyWriter<unknown> => ({
  describe: () => ({ contentType: JSON_TYPE, schema: codec.jsonSchema() }),
  async write(value) {
    const checked = await codec.run(value)
    if (checked.issues) return checked
    // Typed as string, but undefined for values such as undefined or a function.
    const text: string | undefined = JSON.stringify(checked.value)
    return text === undefined ? { issues: [{ message: 'Expected a JSON value' }] } : { value: text }
  },
})

/** Declares some JSON without saying which. Nothing is checked or removed. */
export const json: ReplyWriter<unknown> = jsonWriter({ run: (value) => ({ value }), jsonSchema: () => ({}) })

/** Declares an answer without content. */
export const empty: ReplyWriter<undefined> = {
  describe: () => undefined,
  write: (value) => value === undefined ? { value: null } : { issues: [{ message: 'Expected no content' }] },
}

const essence = (contentType: string): string => (contentType.split(';')[0] ?? '').trim().toLowerCase()

/** Whether a content-type header fits a media type or range. */
export function matchesMedia(header: string | null, expected: string): boolean {
  const range = essence(expected)
  if (range === '*/*') return true
  if (header === null) return false
  const actual = essence(header)
  return range.endsWith('/*') ? actual.startsWith(range.slice(0, -1)) : actual === range
}
