import type { TObject, TSchema } from 'typebox'
import { IsArray, IsCodec, IsObject, IsOptional, IsUnion } from 'typebox'
import { Compile } from 'typebox/compile'
import { Clean, Clone, DecodeUnsafe, EncodeUnsafe, HasCodec } from 'typebox/value'

type Transform = (value: unknown) => unknown

const SCALAR_TYPES: ReadonlySet<unknown> = new Set(['string', 'number', 'integer', 'boolean', 'null'])

// Keywords that depend on which other properties exist. Dropping properties first would change their meaning.
const PROPERTY_KEYWORDS = [
  'patternProperties', 'propertyNames', 'minProperties', 'maxProperties', 'unevaluatedProperties',
  'dependentRequired', 'dependentSchemas', 'allOf', 'anyOf', 'oneOf', 'not', 'if',
]

/**
 * - `decode` turns checked wire data into what handlers receive.
 * - `encode` turns what handlers return into wire data that is yet to be checked, so it may keep undeclared
 *   properties for a strict schema to refuse.
 * - `clean` drops undeclared properties from checked wire data.
 */
export type TransformKind = 'decode' | 'encode' | 'clean'

/** TypeBox's own functions: correct for every schema, but they copy the whole value first. */
function generalTransform(schema: TSchema, kind: TransformKind): Transform {
  const clean: Transform = (value) => Clean(schema, Clone(value))
  if (kind === 'clean') return clean
  if (!HasCodec(schema)) return kind === 'decode' ? clean : (value) => value
  if (kind === 'decode') return (value) => DecodeUnsafe({}, schema, clean(value))
  if (IsUnion(schema)) return encodeUnion(schema.anyOf)
  return (value) => EncodeUnsafe({}, schema, Clone(value))
}

/** TypeBox runs every variant's codec, which fails for a union such as "date or null" when the value is null. */
function encodeUnion(schemas: readonly TSchema[]): Transform {
  const variants = schemas.map((schema) => ({ validator: Compile(schema), encode: compileTransform(schema, 'encode') }))
  return (value) => {
    for (const { validator, encode } of variants) {
      try {
        const wire = encode(value)
        if (validator.Check(wire)) return wire
      } catch {
        // This variant's codec does not take the value; another one may.
      }
    }
    return value
  }
}

const isScalar = (schema: TSchema): boolean =>
  'type' in schema && SCALAR_TYPES.has(schema.type) && !PROPERTY_KEYWORDS.some((keyword) => keyword in schema)

/** An object whose declared properties can be copied one by one. */
const isPlainObject = (schema: TSchema): schema is TObject =>
  IsObject(schema)
  && !('additionalProperties' in schema)
  && !Object.hasOwn(schema.properties, '__proto__') // Assigning it would change the copy's prototype.
  && !PROPERTY_KEYWORDS.some((keyword) => keyword in schema)

/** Whether `encode` already drops every undeclared property, so that `clean` has nothing left to do. */
export function encodesCleanly(schema: TSchema): boolean {
  if (isScalar(schema)) return true
  if (IsCodec(schema)) return false
  if (IsArray(schema)) return encodesCleanly(schema.items)
  return isPlainObject(schema) && Object.values(schema.properties).every(encodesCleanly)
}

/**
 * Copies a value, keeping only declared properties and applying codecs.
 * Plain objects, arrays and scalars get a function built for their shape; other schemas use TypeBox's.
 */
export function compileTransform(schema: TSchema, kind: TransformKind): Transform {
  if (IsCodec(schema)) return generalTransform(schema, kind)
  if (isScalar(schema)) return (value) => value

  if (IsArray(schema)) {
    const item = compileTransform(schema.items, kind)
    return (value) => Array.isArray(value) ? value.map(item) : value
  }

  if (!isPlainObject(schema)) return generalTransform(schema, kind)

  const properties = Object.entries(schema.properties).map(([name, property]) => ({
    name,
    isOptional: IsOptional(property),
    transform: compileTransform(property, kind),
  }))
  return (value) => {
    // Not an object: left as it is, for the check to report.
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
    const source = value as Readonly<Record<string, unknown>>
    const copy: Record<string, unknown> = {}
    for (const { name, isOptional, transform } of properties) {
      const property = source[name]
      if (property !== undefined || (!isOptional && Object.hasOwn(source, name))) copy[name] = transform(property)
    }
    return copy
  }
}
