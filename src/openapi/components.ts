type JsonObject = Readonly<Record<string, unknown>>

export interface Components {
  /** Moves schemas that have an `$id` into shared components and returns references to them. */
  lift(schema: unknown): unknown
  schemas(): JsonObject
}

// Keywords whose value is a map from names to schemas, so its keys must not be read as keywords.
const SCHEMA_MAPS: ReadonlySet<string> = new Set(['properties', 'patternProperties', 'dependentSchemas', '$defs'])
// Keywords whose value is data and is copied as it is.
const DATA: ReadonlySet<string> = new Set(['const', 'enum', 'default', 'examples', 'example', 'required', 'type'])
const COMPONENT_NAME = /^[A-Za-z0-9._-]+$/

const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value)

export function createComponents(): Components {
  const shared = new Map<string, unknown>()

  const share = (id: string, schema: unknown): object => {
    if (!COMPONENT_NAME.test(id)) throw new TypeError(`$id "${id}" cannot name an OpenAPI component; use letters, digits, ".", "_" and "-"`)
    const known = shared.get(id)
    if (known !== undefined && JSON.stringify(known) !== JSON.stringify(schema)) throw new TypeError(`Two different schemas use $id "${id}"`)
    shared.set(id, schema)
    return { $ref: `#/components/schemas/${id}` }
  }

  const liftKeyword = (keyword: string, value: unknown): unknown => {
    if (DATA.has(keyword)) return value
    if (SCHEMA_MAPS.has(keyword) && isObject(value)) {
      return Object.fromEntries(Object.entries(value).map(([name, schema]) => [name, lift(schema)]))
    }
    return lift(value)
  }

  const lift = (schema: unknown): unknown => {
    if (Array.isArray(schema)) return schema.map(lift)
    if (!isObject(schema)) return schema
    if ('$ref' in schema) throw new TypeError(`References such as "${String(schema.$ref)}" are not supported yet; reuse the schema itself and give it an $id`)

    const { $id, $schema: _dialect, ...keywords } = schema
    const lifted = Object.fromEntries(Object.entries(keywords).map(([keyword, value]) => [keyword, liftKeyword(keyword, value)]))
    return typeof $id === 'string' ? share($id, lifted) : lifted
  }

  return { lift, schemas: () => Object.fromEntries(shared) }
}
