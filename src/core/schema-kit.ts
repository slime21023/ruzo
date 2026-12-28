import type { JsonCodec } from './media.ts'

/**
 * The types of one schema library. `bodyValue` is what handlers receive and `replyValue` what they return.
 * Both read `this['schema']`, so inference stays inside the library.
 */
export interface SchemaKit {
  readonly allowed: unknown
  readonly schema: unknown
  readonly bodyValue: unknown
  readonly replyValue: unknown
}

/** Extension point: teaches Ruzo one schema library. Pass it to `actionsFor`. */
export interface Kit<K extends SchemaKit> {
  /** Carries the library's types; never set at run time. */
  readonly _kit?: K
  accepts(schema: unknown): boolean
  // Called only with schemas that `accepts` approved, which the compiler cannot see.
  body(schema: any): JsonCodec
  reply(schema: any): JsonCodec
}

export function assertAccepted(kit: Kit<any>, schema: unknown): void {
  if (!kit.accepts(schema)) throw new TypeError('The schema does not belong to the schema library these actions use')
}

export type SchemaType<K extends SchemaKit, TSchema, TMember extends 'bodyValue' | 'replyValue'> =
  (K & { readonly schema: TSchema })[TMember]
