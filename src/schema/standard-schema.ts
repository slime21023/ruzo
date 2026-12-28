import { actionsFor } from '../core/action.ts'
import { eventsFor } from '../core/events.ts'
import type { Checked, JsonCodec } from '../core/media.ts'
import type { Kit, SchemaKit } from '../core/schema-kit.ts'

type PathSegment = PropertyKey | { readonly key: PropertyKey }
type StandardResult =
  | { readonly value: unknown; readonly issues?: undefined }
  | { readonly issues: readonly { readonly message: string; readonly path?: readonly PathSegment[] | undefined }[] }
type JsonSchemaConverter = (options: { readonly target: 'draft-2020-12' }) => object

/** The parts of https://standardschema.dev that Ruzo uses. `jsonSchema` is needed only for OpenAPI. */
interface StandardSchema<TInput = unknown, TOutput = TInput> {
  readonly '~standard': {
    readonly types?: { readonly input: TInput; readonly output: TOutput } | undefined
    readonly validate: (value: unknown) => StandardResult | Promise<StandardResult>
    readonly jsonSchema?: { readonly input: JsonSchemaConverter; readonly output: JsonSchemaConverter }
  }
}

type InputOf<X> = X extends StandardSchema<infer TInput, any> ? TInput : never
type OutputOf<X> = X extends StandardSchema<any, infer TOutput> ? TOutput : never

interface StandardKit extends SchemaKit {
  readonly allowed: StandardSchema<any, any>
  readonly bodyValue: OutputOf<this['schema']>
  readonly replyValue: InputOf<this['schema']>
}

const segmentName = (segment: PathSegment): string => String(typeof segment === 'object' ? segment.key : segment)

function toChecked(result: StandardResult): Checked<unknown> {
  if (!result.issues) return { value: result.value }
  return { issues: result.issues.map(({ message, path = [] }) => ({ message, path: path.map(segmentName) })) }
}

const codec = (direction: 'input' | 'output') => (schema: StandardSchema): JsonCodec => ({
  run: async (value) => toChecked(await schema['~standard'].validate(value)),
  jsonSchema() {
    const convert = schema['~standard'].jsonSchema?.[direction]
    if (!convert) throw new TypeError('This schema library cannot describe its schemas as JSON Schema, which OpenAPI needs')
    return convert({ target: 'draft-2020-12' })
  },
})

const standardKit: Kit<StandardKit> = {
  // Some libraries represent schemas as functions.
  accepts: (schema) => (typeof schema === 'object' || typeof schema === 'function') && schema !== null && '~standard' in schema,
  body: codec('input'),
  reply: codec('output'),
}

/** Actions whose schemas come from any Standard Schema library, such as Zod. */
export const createActions = actionsFor(standardKit)

/** Declares server-sent events whose `data` fits a schema. */
export const events = eventsFor(standardKit)
