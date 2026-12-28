import type { FilterTarget } from './filter.ts'
import type { Issue } from './media.ts'
import type { Param } from './param.ts'
import type { Route, Routes } from './route.ts'

export interface Entry extends FilterTarget {
  readonly controller: string
  readonly action: string
  readonly segments: readonly string[]
}

export type Match =
  | { readonly kind: 'found'; readonly entry: Entry; readonly segments: readonly string[] }
  | { readonly kind: 'malformed' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'method-not-allowed'; readonly allow: string }

const isParam = (segment: string): boolean => segment.startsWith(':')

const matches = (pattern: readonly string[], path: readonly string[]): boolean =>
  pattern.every((segment, i) => isParam(segment) ? path[i] !== '' : segment === path[i])

/** Whether every path that `later` accepts is already taken by `earlier`. */
const covers = (earlier: Entry, later: Entry): boolean =>
  earlier.route.method === later.route.method
  && earlier.segments.length === later.segments.length
  && earlier.segments.every((segment, i) => isParam(segment) || segment === later.segments[i])

function decodeSegments(path: string): string[] | undefined {
  try {
    return path.split('/').map(decodeURIComponent)
  } catch {
    return undefined
  }
}

function allowedMethods(entries: readonly Entry[]): string {
  const methods = new Set(entries.map((entry) => entry.route.method))
  if (methods.has('GET')) methods.add('HEAD')
  return [...methods].sort().join(', ')
}

export interface RouteTable {
  readonly entries: readonly Entry[]
  find(method: string, path: string): Match
}

/** Routes are tried in the order written, as in Play. A route that can never be reached is an error. */
export function createRouteTable(routes: Routes): RouteTable {
  const entries: Entry[] = []
  const byLength = new Map<number, Entry[]>()

  for (const [controller, group] of Object.entries(routes)) {
    for (const [action, route] of Object.entries(group)) {
      const entry: Entry = { name: `${controller}.${action}`, controller, action, route, segments: route.pattern.split('/') }
      const siblings = byLength.get(entry.segments.length) ?? []
      const earlier = siblings.find((sibling) => covers(sibling, entry))
      if (earlier) {
        throw new TypeError(`${entry.name} (${route.method} ${route.pattern}) can never be reached: ${earlier.name} (${earlier.route.pattern}) comes first`)
      }
      siblings.push(entry)
      byLength.set(entry.segments.length, siblings)
      entries.push(entry)
    }
  }

  return {
    entries,
    find(method, path) {
      const segments = decodeSegments(path)
      if (!segments) return { kind: 'malformed' }

      const here = (byLength.get(segments.length) ?? []).filter((entry) => matches(entry.segments, segments))
      const wanted = method === 'HEAD' ? 'GET' : method
      const entry = here.find((candidate) => candidate.route.method === wanted)
      if (entry) return { kind: 'found', entry, segments }
      return here.length > 0 ? { kind: 'method-not-allowed', allow: allowedMethods(here) } : { kind: 'not-found' }
    },
  }
}

/** Reads path and query parameters. Reports every invalid one, not only the first. */
export function readParams(
  route: Route<any>,
  pattern: readonly string[],
  path: readonly string[],
  query: URLSearchParams,
): { readonly params: Readonly<Record<string, unknown>> } | { readonly issues: readonly Issue[] } {
  const values: [string, unknown][] = []
  const issues: Issue[] = []
  const read = (name: string, param: Param<unknown> | undefined, raw: string) => {
    const value = param?.parse(raw)
    if (value === undefined) issues.push({ message: `Expected ${param?.expected}`, path: [name] })
    else values.push([name, value])
  }

  for (const [i, segment] of pattern.entries()) {
    if (isParam(segment)) read(segment.slice(1), route.path[segment.slice(1)], path[i] ?? '')
  }
  for (const [name, param] of Object.entries(route.query)) {
    const raw = query.get(name)
    if (raw !== null) read(name, param, raw)
  }
  return issues.length > 0 ? { issues } : { params: Object.fromEntries(values) }
}
