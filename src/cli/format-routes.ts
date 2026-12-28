import type { Operation } from '../core/app.ts'

const HEADER = ['METHOD', 'PATH', 'ACTION', 'ACCESS', 'POLICIES']

/** A plain-text table with one line per route, in matching order. */
export function formatRoutes(operations: readonly Operation[]): string {
  const rows = operations.map(({ name, route, action }) =>
    [route.method, route.pattern, name, action.access, action.policies.join(', ') || '-'])
  const table = [HEADER, ...rows]
  const widths = HEADER.map((_, column) => Math.max(...table.map((row) => row[column]?.length ?? 0)))
  return table.map((row) => row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  ').trimEnd()).join('\n')
}
