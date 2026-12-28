import { describeValue } from '../core/describe-value.ts'
import type { ReplyWriter } from '../core/media.ts'
import { scanTemplate } from './scan-template.ts'
import type { Slot } from './scan-template.ts'

/** Markup that is safe to send. Only `html` and `raw` create it, so plain text can never pass for it. */
export class Html {
  readonly #text: string

  constructor(text: string) {
    this.#text = text
  }

  toString(): string {
    return this.#text
  }
}

/** What a template can show. Nothing appears for undefined, null and false, so `${error && html`…`}` works. */
export type HtmlValue = string | number | Html | undefined | null | false | readonly HtmlValue[]

const ENTITIES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (text: string): string => text.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? character)

function render(value: unknown, slot: Slot): string {
  if (value === undefined || value === null || value === false) return ''
  if (Array.isArray(value)) return value.map((item) => render(item, slot)).join('')
  if (value instanceof Html) {
    if (slot === 'attribute') throw new TypeError('An attribute can contain text, but not html`…`')
    return value.toString()
  }
  if (slot === 'tag') throw new TypeError('Between attributes only html`…` can be inserted, such as html`checked`')
  if (typeof value === 'string' || typeof value === 'number') return escape(String(value))
  const hint = value instanceof Promise ? '; is an await missing?' : ''
  throw new TypeError(`html cannot show ${describeValue(value)}${hint}`)
}

// The literal parts of a template are the same array every time, so each template is examined once.
const scanned = new WeakMap<TemplateStringsArray, readonly Slot[]>()

function slotsOf(strings: TemplateStringsArray): readonly Slot[] {
  let slots = scanned.get(strings)
  if (!slots) {
    slots = scanTemplate(strings)
    scanned.set(strings, slots)
  }
  return slots
}

/** Creates markup and escapes every inserted value. Places where escaping cannot help are errors. */
export function html(strings: TemplateStringsArray, ...values: readonly HtmlValue[]): Html {
  const slots = slotsOf(strings)
  let text = strings[0] ?? ''
  values.forEach((value, i) => {
    text += render(value, slots[i] ?? 'text') + (strings[i + 1] ?? '')
  })
  return new Html(text)
}

/** Takes markup as it is, for example from a template engine. Never pass text that a user wrote. */
export function raw(markup: string): Html {
  if (typeof markup !== 'string') throw new TypeError(`raw() expects markup as text, not ${describeValue(markup)}`)
  return new Html(markup)
}

/** Declares an answer that is a web page. */
export const page: ReplyWriter<Html> = {
  describe: () => ({ contentType: 'text/html; charset=utf-8', schema: { type: 'string' } }),
  write: (value) => value instanceof Html
    ? { value: value.toString() }
    : { issues: [{ message: `Expected html\`…\`, not ${describeValue(value)}` }] },
}
