/** Names a value for an error message, without revealing its contents. */
export function describeValue(value: unknown): string {
  if (typeof value !== 'object' || value === null) {
    return value === undefined || value === null || typeof value === 'boolean' ? String(value) : `a ${typeof value}`
  }
  const { constructor } = value
  return typeof constructor === 'function' && constructor.name !== '' ? constructor.name : 'an object'
}
