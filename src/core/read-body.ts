import { matchesMedia } from './media.ts'
import type { BodyReader, Checked } from './media.ts'
import { Refusal } from './refusal.ts'

/** Counts bytes as they are consumed, so the limit holds without a content-length and for every reader. */
function limitBody(request: Request, maxBytes: number): { request: Request; isExceeded(): boolean } {
  let size = 0
  if (!request.body) return { request, isExceeded: () => false }

  const counter = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      size += chunk.byteLength
      if (size > maxBytes) controller.error(new RangeError(`The body exceeds ${maxBytes} bytes`))
      else controller.enqueue(chunk)
    },
  })
  // `duplex` is required for a streamed body but missing from the DOM types.
  const init: RequestInit & { duplex: 'half' } = { body: request.body.pipeThrough(counter), duplex: 'half' }
  return { request: new Request(request, init), isExceeded: () => size > maxBytes }
}

export interface ReadBody {
  readonly body: unknown
  /** Asked again later, because a reader may hand over a stream that the handler consumes. */
  readonly isExceeded: () => boolean
}

export async function readBody(
  reader: BodyReader<unknown>,
  request: Request,
  maxBytes: number,
): Promise<ReadBody | Refusal> {
  const { contentType } = reader.describe()
  if (!matchesMedia(request.headers.get('content-type'), contentType)) {
    return new Refusal(415, [{ message: `Expected the content type ${contentType}` }])
  }
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) return new Refusal(413)

  const limited = limitBody(request, maxBytes)
  let checked: Checked<unknown>
  try {
    checked = await reader.read(limited.request)
  } catch (error) {
    if (limited.isExceeded()) return new Refusal(413)
    throw error
  }
  // A reader may have turned the failed read into an issue of its own.
  if (limited.isExceeded()) return new Refusal(413)
  return checked.issues ? new Refusal(422, checked.issues) : { body: checked.value, isExceeded: limited.isExceeded }
}

/** Refuses NaN in particular, which `Number()` returns for a missing setting and which no size exceeds. */
export function assertByteLimit(name: string, limit: number | undefined): void {
  if (limit !== undefined && !(typeof limit === 'number' && limit >= 0)) {
    throw new TypeError(`${name} must be a number of bytes, not ${String(limit)}`)
  }
}
