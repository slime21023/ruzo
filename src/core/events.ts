import { isAsyncIterable, toByteStream } from './byte-stream.ts'
import { describeValue } from './describe-value.ts'
import { describeIssues, jsonWriter } from './media.ts'
import type { JsonCodec, ReplyWriter } from './media.ts'
import { assertAccepted } from './schema-kit.ts'
import type { Kit, SchemaKit, SchemaType } from './schema-kit.ts'

export interface ServerEvent<T> {
  readonly data: T
  /** The name browsers listen for. Without one it is `message`. */
  readonly event?: string
  /** Browsers send the last one in `last-event-id` when they reconnect. */
  readonly id?: string
}

export interface EventsOptions {
  /** After this many silent milliseconds a comment is sent, so that proxies keep the connection. Defaults to 15000. */
  readonly keepAliveMs?: number
}

const DEFAULT_KEEP_ALIVE_MS = 15_000

function formatField(name: 'event' | 'id', value: unknown): string {
  if (value === undefined) return ''
  // A line break would start another field, and with it an event the action never sent.
  if (typeof value !== 'string' || /[\r\n\0]/.test(value)) {
    throw new TypeError(`The ${name} of an event must be text without line breaks`)
  }
  return `${name}: ${value}\n`
}

async function* formatEvents(source: AsyncIterable<ServerEvent<unknown>>, codec: JsonCodec): AsyncGenerator<string> {
  const writer = jsonWriter(codec)
  for await (const item of source) {
    if (typeof item !== 'object' || item === null || !('data' in item)) {
      throw new TypeError(`An event must be an object with "data", not ${describeValue(item)}`)
    }
    const written = await writer.write(item.data)
    if (written.issues) throw new TypeError(`An event does not fit its declaration (${describeIssues(written.issues)})`)
    // JSON has no raw line breaks, so the data always fits on one line.
    yield `${formatField('event', item.event)}${formatField('id', item.id)}data: ${String(written.value)}\n\n`
  }
}

/** Schema-library entry points call this to publish an `events` bound to their kit. */
export const eventsFor = <K extends SchemaKit>(kit: Kit<K>) =>
  /** Declares server-sent events. The action returns an async generator, and `data` of each event fits the schema. */
  <X extends K['allowed']>(
    schema: X,
    { keepAliveMs = DEFAULT_KEEP_ALIVE_MS }: EventsOptions = {},
  ): ReplyWriter<AsyncIterable<ServerEvent<SchemaType<K, X, 'replyValue'>>>> => {
    assertAccepted(kit, schema)
    if (!(typeof keepAliveMs === 'number' && keepAliveMs > 0)) {
      throw new TypeError(`keepAliveMs must be a positive number of milliseconds, not ${String(keepAliveMs)}`)
    }
    const codec = kit.reply(schema)
    return {
      describe: () => ({
        contentType: 'text/event-stream',
        // OpenAPI 3.1 has no way to say "a sequence of these".
        get schema() { return { description: 'The JSON data of each event', allOf: [codec.jsonSchema()] } },
      }),
      write(source) {
        if (!isAsyncIterable(source)) return { issues: [{ message: `Expected an async generator, not ${describeValue(source)}` }] }
        return { value: toByteStream(formatEvents(source, codec), { whileSilent: { send: ':\n\n', afterMs: keepAliveMs } }) }
      },
    }
  }
