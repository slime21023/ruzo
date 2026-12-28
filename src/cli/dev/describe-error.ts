import { sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Problem } from './problem.ts'

/** Bun describes a syntax error with a position instead of a stack. */
interface Positioned {
  readonly position?: { readonly file: string; readonly line: number; readonly column: number } | null
}

/** The stack of an error and of everything that caused it, as text that can be sent to another process. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const { position }: Error & Positioned = error
  const place = position ? `\n    at ${position.file}:${position.line}:${position.column}` : ''
  const own = `${error.stack || `${error.name}: ${error.message}`}${place}`
  return error.cause === undefined ? own : `${own}\nCaused by: ${describeError(error.cause)}`
}

/** Leaves only the stack frames in the user's own files. */
export function toProblem(title: string, text: string, root: string): Problem {
  const prefixes = [root + sep, `${pathToFileURL(root).href}/`]
  const isOwn = (frame: string): boolean => prefixes.some((prefix) => frame.includes(prefix)) && !/[\\/]node_modules[\\/]/.test(frame)
  const summary = text.split('\n').filter((line) => !/^\s+at /.test(line) || isOwn(line)).join('\n').trimEnd()
  return { title, summary, ...(summary === text.trimEnd() ? {} : { details: text }) }
}
