import type { StaticDecode, TSchema } from 'typebox'
import { Compile } from 'typebox/compile'
import { actionsFor } from '../core/action.ts'
import { eventsFor } from '../core/events.ts'
import type { Checked, JsonCodec } from '../core/media.ts'
import type { Kit, SchemaKit } from '../core/schema-kit.ts'
import { compileTransform, encodesCleanly } from './typebox-transform.ts'

type AsSchema<X> = X extends TSchema ? X : never

interface TypeBoxKit extends SchemaKit {
  /** TSchema alone would accept any object, including the schemas of other libraries. */
  readonly allowed: TSchema & { readonly '~standard'?: never }
  readonly bodyValue: StaticDecode<AsSchema<this['schema']>>
  readonly replyValue: StaticDecode<AsSchema<this['schema']>>
}

/** Runs `create` on first use, so that importing a controller stays cheap. */
function lazy<T>(create: () => T): () => T {
  let created: { readonly value: T } | undefined
  return () => (created ??= { value: create() }).value
}

const jsonPointerPath = (pointer: string): string[] =>
  pointer.split('/').slice(1).map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'))

function createCheck(schema: TSchema): (wire: unknown) => Checked<unknown> {
  const validator = lazy(() => Compile(schema))
  return (wire) => {
    if (validator().Check(wire)) return { value: wire }
    return { issues: validator().Errors(wire).map(({ message, instancePath }) => ({ message, path: jsonPointerPath(instancePath) })) }
  }
}

// Value.Decode and Value.Encode are avoided: with a codec present they also convert, so "5" would pass as a number.
const typeBoxKit: Kit<TypeBoxKit> = {
  accepts: (schema) => typeof schema === 'object' && schema !== null && !('~standard' in schema),
  body(schema: TSchema): JsonCodec {
    const check = createCheck(schema)
    const decode = lazy(() => compileTransform(schema, 'decode'))
    return {
      jsonSchema: () => schema,
      run(wire) {
        const checked = check(wire)
        return checked.issues ? checked : { value: decode()(checked.value) }
      },
    }
  },
  reply(schema: TSchema): JsonCodec {
    const check = createCheck(schema)
    const encode = lazy(() => compileTransform(schema, 'encode'))
    const clean = lazy(() => encodesCleanly(schema) ? undefined : compileTransform(schema, 'clean'))
    return {
      jsonSchema: () => schema,
      run(value) {
        const checked = check(encode()(value))
        const cleanUp = clean()
        return checked.issues || !cleanUp ? checked : { value: cleanUp(checked.value) }
      },
    }
  },
}

/** Actions whose schemas come from TypeBox. */
export const createActions = actionsFor(typeBoxKit)

/** Declares server-sent events whose `data` fits a schema. */
export const events = eventsFor(typeBoxKit)
