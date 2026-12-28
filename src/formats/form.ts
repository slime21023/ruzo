import type { BodyReader, Checked, Issue } from '../core/media.ts'
import type { Param } from '../core/param.ts'

/** One declared field of a form. Create it with `file`, `files` or `optional`, or use a Param such as `int`. */
export interface FormField<T, IsOptional extends boolean = boolean> {
  /** Gets every value sent under the name. */
  parse(values: readonly FormDataEntryValue[]): Checked<T>
  readonly jsonSchema: object
  /** How much the files of this field may add to the body; undefined for text. */
  readonly fileBytes: number | undefined
  readonly isOptional: IsOptional
}

export interface FileOptions {
  /** The largest file accepted. The limit of the whole body follows from it. */
  readonly maxBytes: number
}

export interface FilesOptions extends FileOptions {
  readonly maxCount: number
}

const issue = (message: string): { readonly issues: readonly Issue[] } => ({ issues: [{ message }] })

function assertPositive(name: string, value: unknown): void {
  if (!(typeof value === 'number' && value > 0)) throw new TypeError(`${name} must be a positive number, not ${String(value)}`)
}

/**
 * Whether the user filled in the input. Browsers send blank text, and an empty file without a name.
 * Bun leaves that name undefined, and Node.js sends such a file as blank text.
 */
const isGiven = (value: FormDataEntryValue): boolean =>
  typeof value === 'string' ? value !== '' : value.size > 0 || Boolean(value.name)

const BINARY = { type: 'string', format: 'binary' }

/**
 * Any number of files up to `maxCount`, also none.
 * Check their content before you trust it: the client chooses name and type freely.
 */
export function files({ maxBytes, maxCount }: FilesOptions): FormField<readonly File[], false> {
  assertPositive('maxBytes', maxBytes)
  assertPositive('maxCount', maxCount)
  return {
    parse(values) {
      const given = values.filter(isGiven)
      const found = given.filter((value) => typeof value !== 'string')
      if (found.length < given.length) return issue('Expected files')
      if (found.length > maxCount) return issue(`Expected at most ${maxCount} files`)
      if (found.some(({ size }) => size > maxBytes)) return issue(`Expected files of at most ${maxBytes} bytes`)
      return { value: found }
    },
    jsonSchema: { type: 'array', items: BINARY, maxItems: maxCount },
    fileBytes: maxBytes * maxCount,
    isOptional: false,
  }
}

/** One file. Check its content before you trust it: the client chooses name and type freely. */
export function file({ maxBytes }: FileOptions): FormField<File, false> {
  assertPositive('maxBytes', maxBytes)
  return {
    parse(values) {
      const [value, ...others] = values.filter(isGiven)
      if (value === undefined || typeof value === 'string' || others.length > 0) return issue('Expected one file')
      return value.size > maxBytes ? issue(`Expected at most ${maxBytes} bytes`) : { value }
    },
    jsonSchema: BINARY,
    fileBytes: maxBytes,
    isOptional: false,
  }
}

const textField = <T>(param: Param<T>): FormField<T, false> => ({
  parse(values) {
    const [text, ...others] = values
    const value = typeof text === 'string' && others.length === 0 ? param.parse(text) : undefined
    return value === undefined ? issue(`Expected ${param.expected}`) : { value }
  },
  jsonSchema: param.jsonSchema,
  fileBytes: undefined,
  isOptional: false,
})

const toField = <T>(field: Param<T> | FormField<T>): FormField<T> => 'format' in field ? textField(field) : field

/** Leaves the field out when it is missing or was left blank, as browsers send an untouched input. */
export function optional<T>(field: Param<T> | FormField<T, false>): FormField<T, true> {
  const inner = toField(field)
  return {
    ...inner,
    parse(values) {
      const given = values.filter(isGiven)
      // Never read: `form` leaves the name out.
      return given.length === 0 ? { value: undefined as T } : inner.parse(given)
    },
    isOptional: true,
  }
}

// Each field has its own value type, so a mixed record can only be described with `any`.
export type FormFields = Readonly<Record<string, Param<any> | FormField<any>>>

type FieldValue<X> = X extends FormField<infer T> ? T : X extends Param<infer T> ? T : never
type OptionalNames<F> = { [K in keyof F]: F[K] extends FormField<any, true> ? K : never }[keyof F]
type Flatten<T> = { [K in keyof T]: T[K] } & {}

export type FormValue<F> = Flatten<
  & { readonly [K in Exclude<keyof F, OptionalNames<F>>]: FieldValue<F[K]> }
  & { readonly [K in OptionalNames<F>]?: FieldValue<F[K]> }
>

/** A form that can also be read by `attempt`. */
export interface FormReader<F extends FormFields> extends BodyReader<FormValue<F>> {
  readonly fields: F
}

/** Room for the text fields and the parts between files. */
const TEXT_BYTES = 1024 * 1024

const readFormData = (request: Request): Promise<FormData | undefined> => request.formData().catch(() => undefined)

function checkFields<F extends FormFields>(fields: F, data: FormData): Checked<FormValue<F>> {
  const issues: Issue[] = []
  const values: [string, unknown][] = []
  for (const [name, field] of Object.entries(fields)) {
    const checked = toField(field).parse(data.getAll(name))
    if (checked.issues) issues.push(...checked.issues.map(({ message }) => ({ message, path: [name] })))
    else if (checked.value !== undefined) values.push([name, checked.value])
  }
  return issues.length > 0 ? { issues } : { value: Object.fromEntries(values) as FormValue<F> }
}

/**
 * Reads what an HTML form sends. A form with files is `multipart/form-data`, any other is
 * `application/x-www-form-urlencoded`. The whole body is held in memory; use `stream` for large files.
 */
export function form<const F extends FormFields>(fields: F): FormReader<F> {
  const entries = Object.entries(fields).map(([name, field]) => [name, toField(field)] as const)
  const fileBytes = entries.flatMap(([, field]) => field.fileBytes ?? [])
  const contentType = fileBytes.length > 0 ? 'multipart/form-data' : 'application/x-www-form-urlencoded'

  return {
    fields,
    ...(fileBytes.length > 0 ? { maxBytes: fileBytes.reduce((total, bytes) => total + bytes, TEXT_BYTES) } : {}),
    describe: () => ({
      contentType,
      schema: {
        type: 'object',
        required: entries.flatMap(([name, { isOptional }]) => isOptional ? [] : [name]),
        properties: Object.fromEntries(entries.map(([name, { jsonSchema }]) => [name, jsonSchema])),
      },
    }),
    async read(request) {
      const data = await readFormData(request)
      return data ? checkFields(fields, data) : issue(`Expected a form as ${contentType}`)
    },
  }
}

export type Attempt<F extends FormFields> =
  | { readonly ok: true; readonly value: FormValue<F> }
  | {
    readonly ok: false
    /** What is wrong, by field. */
    readonly errors: { readonly [K in keyof F]?: string }
    /** The text that was sent for each field, to fill in the form again. Blank for files. */
    readonly texts: { readonly [K in keyof F]: string }
  }

/** Gives a form to the handler also when fields are wrong, so that it can be shown again instead of a plain 422. */
export const attempt = <const F extends FormFields>(reader: FormReader<F>): BodyReader<Attempt<F>> => ({
  ...reader,
  async read(request) {
    const data = await readFormData(request)
    if (!data) return issue(`Expected a form as ${reader.describe().contentType}`)
    const checked = checkFields(reader.fields, data)
    if (!checked.issues) return { value: { ok: true, value: checked.value } }

    const errors = Object.fromEntries(checked.issues.map(({ message, path = [] }) => [path[0], message]))
    const texts = Object.fromEntries(Object.keys(reader.fields).map((name) => {
      const text = data.get(name)
      return [name, typeof text === 'string' ? text : '']
    }))
    return { value: { ok: false, errors, texts } as Attempt<F> }
  },
})
