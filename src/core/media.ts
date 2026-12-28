import { describeValue } from './describe-value.ts'

/** Why a value was not accepted. */
export interface Issue {
  readonly message: string
  readonly path?: readonly string[]
}

/** For errors that developers read. */
export const describeIssues = (issues: readonly Issue[]): string =>
  issues.map(({ path = [], message }) => `/${path.join('/')}: ${message}`).join('; ')

export type Checked<T> =
  | { readonly value: T; readonly issues?: undefined }
  | { readonly issues: readonly Issue[] }

/** What a body looks like on the network. Used for content types and OpenAPI. */
export interface Media {
  readonly contentType: string
  /** Read only for OpenAPI, so an expensive one can be a getter. */
  readonly schema: object
}

/** Extension point: turns a request into a value. JSON is the built-in reader. */
export interface BodyReader<out T> {
  /** Requests with another content type are answered with 415. The type may be a range such as `image/*`. */
  describe(): Media
  read(request: Request): Promise<Checked<T>>
  /** The limit this format needs. It applies when the action sets none, and comes before the one of the app. */
  readonly maxBytes?: number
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

/** Creates the schema only for OpenAPI. Requests need just the content type, and not every library has JSON Schema. */
const jsonMedia = (codec: JsonCodec): Media => ({
  contentType: 'application/json',
  get schema() { return codec.jsonSchema() },
})

export const jsonReader = (codec: JsonCodec): BodyReader<unknown> => ({
  describe: () => jsonMedia(codec),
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

function stringify(value: unknown): Checked<string> {
  // Typed as string, but undefined for values such as undefined or a function.
  const text: string | undefined = JSON.stringify(value)
  return text === undefined ? { issues: [{ message: 'Expected a JSON value' }] } : { value: text }
}

export const jsonWriter = (codec: JsonCodec): ReplyWriter<unknown> => ({
  describe: () => jsonMedia(codec),
  async write(value) {
    const checked = await codec.run(value)
    return checked.issues ? checked : stringify(checked.value)
  },
})

/** Finds values that JSON.stringify would silently turn into `{}`. */
function findLostValues(value: unknown, path: readonly string[] = []): Issue[] {
  if (typeof value !== 'object' || value === null || typeof Reflect.get(value, 'toJSON') === 'function') return []
  if (typeof Reflect.get(value, 'then') === 'function') return [{ message: 'Found a Promise; is an await missing?', path }]
  if (value instanceof Map || value instanceof Set) return [{ message: `A ${describeValue(value)} has no JSON form`, path }]
  return Object.entries(value).flatMap(([key, item]) => findLostValues(item, [...path, key]))
}

/** Declares some JSON without saying which. Nothing is removed, so every field is sent. */
export const json: ReplyWriter<unknown> = {
  describe: () => ({ contentType: 'application/json', schema: {} }),
  write(value) {
    const written = stringify(value) // First, because it refuses the cycles that the search would follow forever.
    const issues = findLostValues(value)
    return issues.length > 0 ? { issues } : written
  },
}

/** A writer whose answers never have content. */
export interface EmptyWriter extends ReplyWriter<undefined> {
  describe(): undefined
}

/** Declares an answer without content. */
export const empty: EmptyWriter = {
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
