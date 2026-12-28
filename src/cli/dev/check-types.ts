import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Problem } from './problem.ts'

export interface Compiler {
  /** The script behind the `tsc` command. */
  readonly script: string
  /** Keeps what the compiler learned, which makes the next check several times faster. */
  readonly cache: string
}

/** Finds the project's own TypeScript, as Node.js would: in the nearest node_modules that has it. */
export function findCompiler(root: string): Compiler | undefined {
  for (let directory = root; ; directory = dirname(directory)) {
    const modules = join(directory, 'node_modules')
    const manifest = join(modules, 'typescript/package.json')
    if (existsSync(manifest)) {
      const { bin }: { readonly bin: { readonly tsc: string } } = JSON.parse(readFileSync(manifest, 'utf8'))
      return { script: join(modules, 'typescript', bin.tsc), cache: join(modules, '.cache/ruzo/dev.tsbuildinfo') }
    }
    if (directory === dirname(directory)) return undefined
  }
}

/** Runs `tsc` once. Its command line is used because TypeScript 7 has no stable programming interface. */
export function checkTypes(root: string, compiler: Compiler, project: string, signal: AbortSignal): Promise<readonly Problem[]> {
  const args = ['--noEmit', '--pretty', 'false', '--incremental', '--tsBuildInfoFile', compiler.cache, '--project', project]
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [compiler.script, ...args], { cwd: root, signal, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { output += chunk })
    child.on('error', (error) => resolve([{ title: 'tsc could not run', summary: error.message }]))
    child.on('close', (code) => {
      const problems = parseTypeErrors(output)
      const isExplained = code === 0 || problems.length > 0
      resolve(isExplained ? problems : [{ title: `tsc failed with exit code ${code}`, summary: output.trim() }])
    })
  })
}

const ERROR = /^(?:(?<file>.+?)\((?<line>\d+),(?<column>\d+)\): )?error (?<code>TS\d+): (?<message>.*)$/

/** Reads the output of `tsc --pretty false`: one line for each error, followed by indented lines that explain it. */
export function parseTypeErrors(output: string): readonly Problem[] {
  const errors: { readonly groups: Readonly<Record<string, string | undefined>>; readonly lines: string[] }[] = []
  for (const line of output.split(/\r?\n/)) {
    const groups = ERROR.exec(line)?.groups
    if (groups) errors.push({ groups, lines: [groups.message ?? ''] })
    else if (/^\s+\S/.test(line)) errors.at(-1)?.lines.push(line)
  }
  return errors.map(({ groups: { file, line, column, code }, lines }) => ({
    title: code ?? 'tsc',
    summary: summarize(lines),
    ...(lines.length > 1 ? { details: lines.join('\n') } : {}),
    ...(file === undefined ? {} : { location: { file, line: Number(line), column: Number(column) } }),
  }))
}

/** The last line says what is wrong. Those above say where it was noticed, of which only the property names help. */
function summarize(lines: readonly string[]): string {
  const properties = lines.flatMap((line) => /Types of property '(.+)' are incompatible/.exec(line)?.[1] ?? [])
  const reason = lines.at(-1)?.trim() ?? ''
  return properties.length > 0 ? `${properties.join(' › ')}: ${reason}` : reason
}
