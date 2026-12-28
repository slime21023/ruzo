/** Where a value is inserted: between tags, between the attributes of a tag, or inside a quoted attribute. */
export type Slot = 'text' | 'tag' | 'attribute'

type State =
  | { readonly in: 'text' }
  | { readonly in: 'comment' }
  | { readonly in: 'code'; readonly element: string }
  | { readonly in: 'tag'; readonly element: string }
  | { readonly in: 'attribute'; readonly element: string; readonly name: string; readonly quote: string }

const TEXT: State = { in: 'text' }
const TAG_START = /<!--|<\/?([a-z][^\s/>]*)/gi
const ATTRIBUTE_START = /([^\s"'>/=]+)\s*=\s*(["'])|>/g

/** Moves through one literal part of a template and says where it ends. */
function advance(literal: string, start: State): State {
  let state = start
  let position = 0
  /** Finds the next match and moves behind it. */
  const next = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = position
    const match = pattern.exec(literal)
    position = match ? pattern.lastIndex : literal.length
    return match
  }

  while (position < literal.length) {
    if (state.in === 'text') {
      const match = next(TAG_START)
      if (match) state = match[1] === undefined ? { in: 'comment' } : { in: 'tag', element: match[0].slice(1).toLowerCase() }
    } else if (state.in === 'comment') {
      if (next(/-->/g)) state = TEXT
    } else if (state.in === 'code') {
      if (next(new RegExp(`</${state.element}\\s*>`, 'gi'))) state = TEXT
    } else if (state.in === 'attribute') {
      if (next(state.quote === '"' ? /"/g : /'/g)) state = { in: 'tag', element: state.element }
    } else {
      const { element } = state
      const match = next(ATTRIBUTE_START)
      const [, name, quote] = match ?? []
      if (name !== undefined && quote !== undefined) state = { in: 'attribute', element, name: name.toLowerCase(), quote }
      else if (match) state = element === 'script' || element === 'style' ? { in: 'code', element } : TEXT
    }
  }
  return state
}

function toSlot(state: State, literal: string): Slot {
  const place = `after \`${literal.trim().slice(-30)}\``
  switch (state.in) {
    case 'text':
      if (/<\/?$/.test(literal)) throw new TypeError(`html cannot insert the name of a tag ${place}`)
      return 'text'
    case 'comment':
      throw new TypeError(`html cannot insert a value into a comment ${place}`)
    case 'code':
      throw new TypeError(`html cannot insert a value into <${state.element}> ${place}; put it into a data attribute`)
    case 'attribute':
      if (state.name.startsWith('on')) throw new TypeError(`html cannot insert a value into the script in ${state.name} ${place}; put it into a data attribute`)
      if (state.name === 'srcdoc') throw new TypeError(`html cannot insert a value into srcdoc ${place}; it would be read as a page`)
      return 'attribute'
    case 'tag':
      if (/=\s*$/.test(literal)) throw new TypeError(`html needs quotes around the value ${place}`)
      if (!/\s$/.test(literal)) throw new TypeError(`html cannot insert a part of a name ${place}`)
      return 'tag'
  }
}

/** Finds out where each value goes, and refuses places where escaping would not make it safe. */
export function scanTemplate(literals: readonly string[]): readonly Slot[] {
  let state = TEXT
  const slots: Slot[] = []
  literals.forEach((literal, i) => {
    state = advance(literal, state)
    if (i < literals.length - 1) slots.push(toSlot(state, literal))
  })
  // Otherwise the next fragment would be read as something other than what it was checked as.
  if (state.in !== 'text') throw new TypeError(`html ends inside ${state.in === 'code' ? `<${state.element}>` : `a ${state.in === 'attribute' ? 'quoted attribute' : state.in}`}`)
  return slots
}
