#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { openapi } from '../openapi/document.ts'
import type { OpenApiConfig } from '../openapi/document.ts'
import { runDev } from './dev/run-dev.ts'
import { loadEnvFile, readOuterEnv } from './env-file.ts'
import { formatRoutes } from './format-routes.ts'

const USAGE = `Usage:
  ruzo dev [app] [--port <number>]                 Serve the app, reload it on every change and check its types
           [--project <tsconfig>] [--no-typecheck]
  ruzo openapi [config] [--out <file>] [--check]   Write the OpenAPI document, or check that it is up to date
  ruzo routes [config]                             List every route with its action, access and policies

The app defaults to app.ts and the port to PORT, then 3000.
Variables in .env are loaded, except those that are already set.
The config defaults to openapi.config.ts, then openapi.config.js.`

const EXIT_OUT_OF_DATE = 1
const EXIT_FAILED = 2
const DEFAULT_CONFIGS = ['openapi.config.ts', 'openapi.config.js']

async function loadConfig(path: string | undefined): Promise<OpenApiConfig> {
  const file = path ?? DEFAULT_CONFIGS.find((candidate) => existsSync(candidate))
  if (file === undefined) throw new Error(`No config found; create ${DEFAULT_CONFIGS[0]} or pass its path`)
  const module: { readonly default?: Partial<OpenApiConfig> } = await import(pathToFileURL(resolve(file)).href)
  if (typeof module.default?.app?.operations !== 'function' || !module.default.info) {
    throw new Error(`${file} must export default { app, info }`)
  }
  return module.default as OpenApiConfig
}

async function readIfPresent(path: string): Promise<string | undefined> {
  return existsSync(path) ? readFile(path, 'utf8') : undefined
}

async function runOpenApi(config: OpenApiConfig, out: string, isCheck: boolean): Promise<number> {
  const text = `${JSON.stringify(await openapi(config), null, 2)}\n`
  if (!isCheck) {
    await writeFile(out, text)
    console.log(`Wrote ${out}`)
    return 0
  }
  // Git may check files out with CRLF on Windows.
  if ((await readIfPresent(out))?.replaceAll('\r\n', '\n') !== text) {
    console.error(`${out} is out of date; run: ruzo openapi`)
    return EXIT_OUT_OF_DATE
  }
  console.log(`${out} is up to date`)
  return 0
}

async function main(args: string[]): Promise<number> {
  const { positionals: [command, path], values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: 'string', default: 'openapi.json' },
      check: { type: 'boolean', default: false },
      port: { type: 'string' },
      project: { type: 'string', default: 'tsconfig.json' },
      'no-typecheck': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.help) {
    console.log(USAGE)
    return 0
  }
  if (command === 'dev') {
    const env = readOuterEnv()
    loadEnvFile() // It may set PORT.
    const port = values.port ?? (process.env.PORT || '3000')
    return runDev({ entry: path, port, project: values.project, typecheck: !values['no-typecheck'], env })
  }
  loadEnvFile()
  if (command === 'openapi') return runOpenApi(await loadConfig(path), values.out, values.check)
  if (command === 'routes') {
    console.log(formatRoutes(await (await loadConfig(path)).app.operations()))
    return 0
  }
  console.error(USAGE)
  return EXIT_FAILED
}

const exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  return EXIT_FAILED
})
// Importing the app may leave timers or connections open, which would keep the process alive.
process.stdout.write('', () => process.exit(exitCode))
