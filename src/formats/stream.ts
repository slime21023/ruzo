import { isAsyncIterable, toByteStream } from '../core/byte-stream.ts'
import type { Chunk } from '../core/byte-stream.ts'
import { describeValue } from '../core/describe-value.ts'
import type { BodyReader, Media, ReplyWriter } from '../core/media.ts'

/** What an action may answer with: a web stream, or an async generator of text and bytes. */
export type StreamSource = ReadableStream<Uint8Array> | AsyncIterable<Chunk>

export interface StreamFormat extends BodyReader<ReadableStream<Uint8Array>>, ReplyWriter<StreamSource> {
  describe(): Media
}

const MEDIA_TYPE = /^[\w!#$&^.+*-]+\/[\w!#$&^.+*-]+(\s*;.*)?$/

/**
 * Raw content that is passed on piece by piece and never held in memory as a whole.
 * As a body it gives the handler a stream; as an answer it takes one. A body may accept a range such as `image/*`.
 */
export function stream(contentType: string): StreamFormat {
  if (!MEDIA_TYPE.test(contentType)) throw new TypeError(`stream() expects a content type such as text/csv, not "${contentType}"`)
  return {
    describe: () => ({ contentType, schema: { type: 'string', format: 'binary' } }),
    read: async ({ body }) => ({ value: body ?? new ReadableStream({ start: (controller) => controller.close() }) }),
    write(source) {
      if (source instanceof ReadableStream) return { value: source as ReadableStream<Uint8Array<ArrayBuffer>> }
      if (isAsyncIterable(source)) return { value: toByteStream(source) }
      return { issues: [{ message: `Expected a stream or an async generator, not ${describeValue(source)}` }] }
    },
  }
}
