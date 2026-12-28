import { describeValue } from './describe-value.ts'

export type Chunk = string | Uint8Array

export const isAsyncIterable = (value: unknown): value is AsyncIterable<unknown> =>
  typeof value === 'object' && value !== null && typeof Reflect.get(value, Symbol.asyncIterator) === 'function'

export interface ByteStreamOptions {
  /** Sent whenever the source stays silent for `afterMs`. */
  readonly whileSilent?: { readonly send: string; readonly afterMs: number }
}

/**
 * Turns an async generator into a stream that takes one chunk at a time, so a slow client slows the source down.
 * Leaving early ends the generator, which then runs its `finally`.
 */
export function toByteStream(source: AsyncIterable<Chunk>, { whileSilent }: ByteStreamOptions = {}): ReadableStream<Uint8Array<ArrayBufferLike>> {
  const encoder = new TextEncoder()
  const iterator = source[Symbol.asyncIterator]()
  let pending: Promise<IteratorResult<Chunk>> | undefined
  let isCancelled = false

  /** Undefined when the source stayed silent; it is then still being waited for. */
  const next = async (): Promise<IteratorResult<Chunk> | undefined> => {
    pending ??= iterator.next()
    if (!whileSilent) return pending
    let timer: ReturnType<typeof setTimeout> | undefined
    const silence = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, whileSilent.afterMs, undefined) })
    try {
      return await Promise.race([pending, silence])
    } finally {
      clearTimeout(timer)
    }
  }

  const encode = (chunk: unknown): Uint8Array => {
    if (typeof chunk === 'string') return encoder.encode(chunk)
    if (chunk instanceof Uint8Array) return chunk
    throw new TypeError(`A stream can send text and bytes, not ${describeValue(chunk)}`)
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const result = await next()
      if (isCancelled) return
      if (!result) {
        controller.enqueue(encoder.encode(whileSilent?.send))
        return
      }
      pending = undefined
      if (result.done) {
        controller.close()
        return
      }
      try {
        controller.enqueue(encode(result.value))
      } catch (error) {
        await iterator.return?.()
        throw error
      }
    },
    async cancel() {
      isCancelled = true
      await iterator.return?.()
    },
  }, { highWaterMark: 0 })
}
