import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import type { Problem } from './types.ts'

export function findCompiler(root: string): string {
  const manifest = createRequire(join(root, 'package.json')).resolve('typescript/package.json')
  return join(dirname(manifest), JSON.parse(readFileSync(manifest, 'utf8')).bin.tsc)
}

/** Runs the project's own compiler once. TypeScript 7 has no stable API, but its command line did not change. */
export function checkTypes(root: string, compiler: string, project: string, signal: AbortSignal): Promise<Problem[]> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [compiler, '--noEmit', '--pretty', 'false', '-p', project,
      '--incremental', '--tsBuildInfoFile', join(root, 'node_modules/.cache/ruzo/dev.tsbuildinfo')], { cwd: root, signal, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('error', reject)
    child.on('close', (code) => {
      const problems = parse(root, output)
      if (code !== 0 && problems.length === 0) problems.push({ title: `tsc exited with ${code}`, text: output })
      done(problems)
    })
  })
}

export function parse(root: string, output: string): Problem[] {
  const problems: Problem[] = []
  for (const line of output.split(/\r?\n/)) {
    const found = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line)
    const last = problems.at(-1)
    if (found) problems.push({ title: `${found[4]}`, text: found[5]!, file: found[1]!, line: Number(found[2]), column: Number(found[3]) })
    else if (/^error TS/.test(line)) problems.push({ title: 'tsc', text: line })
    else if (last && /^\s/.test(line)) last.text += `\n${line}`
  }
  return problems
}
export function excerpt(root: string, { file, line = 1 }: Problem): string {
  if (!file || !existsSync(resolve(root, file))) return ''
  const lines = readFileSync(resolve(root, file), 'utf8').split(/\r?\n/)
  return lines.slice(Math.max(0, line - 3), line + 2).map((text, i) => {
    const n = Math.max(0, line - 3) + i + 1
    return `${n === line ? '>' : ' '} ${String(n).padStart(4)}  ${text}`
  }).join('\n')
}
