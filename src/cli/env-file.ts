import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'

/**
 * Adds the variables of `.env` in the current directory to `process.env`. Variables that are already set win.
 * Bun has done this before any code runs, also for files such as `.env.local`.
 */
export function loadEnvFile(): void {
  if (process.versions.bun) return
  // A directory with this name is not ours, for example a Python environment.
  if (statSync('.env', { throwIfNoEntry: false })?.isFile()) process.loadEnvFile('.env')
}

/** The files that the current runtime reads, all of them in the directory where it runs. */
export function isEnvFile(name: string): boolean {
  return process.versions.bun ? /^\.env(?:\.(?:development|production|test))?(?:\.local)?$/.test(name) : name === '.env'
}

/**
 * The variables that were set outside of `.env`. A new process started with them reads the file as it is then, while
 * one that inherits everything would keep the old values. Call this before `loadEnvFile`.
 */
export function readOuterEnv(): NodeJS.ProcessEnv {
  if (!process.versions.bun) return { ...process.env }
  // Bun does not tell where a variable came from, so a process that inherits nothing shows what the files contain.
  const { NODE_ENV, SystemRoot } = process.env
  const env = { ...(NODE_ENV === undefined ? {} : { NODE_ENV }), ...(SystemRoot === undefined ? {} : { SystemRoot }) }
  const { stdout, stderr, status, error } = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(process.env))'], { env, encoding: 'utf8' })
  if (status !== 0) throw new Error(`Cannot read .env: ${error?.message ?? stderr}`)
  const fromFiles: Readonly<Record<string, string>> = JSON.parse(stdout)
  return Object.fromEntries(Object.entries(process.env).filter(([name, value]) => name in env || fromFiles[name] !== value))
}
