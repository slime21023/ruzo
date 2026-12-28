// The child process of `ruzo dev`: serves one version of the app and tells the parent how that went.
import { pathToFileURL } from 'node:url'
import { loadEnvFile } from '../env-file.ts'
import { describeError } from './describe-error.ts'

export type RunnerMessage =
  | { readonly kind: 'listening'; readonly url: string }
  | { readonly kind: 'failed'; readonly text: string }

const send = (message: RunnerMessage): Promise<void> => new Promise((resolve) => {
  if (process.send) process.send(message, undefined, undefined, () => resolve())
  else resolve()
})

async function loadApp(entry: string) {
  const { default: app } = await import(pathToFileURL(entry).href)
  if (typeof app?.fetch !== 'function' || typeof app.ready !== 'function') {
    throw new Error(`${entry} must export default createApp(...)`)
  }
  return app
}

process.on('disconnect', () => process.exit()) // The parent is gone, so nobody could stop this process.
process.on('uncaughtExceptionMonitor', (error) => void send({ kind: 'failed', text: describeError(error) }))

try {
  loadEnvFile()
  const app = await loadApp(process.argv[2] ?? '')
  const { serve } = await (process.versions.bun ? import('../../serve/bun.ts') : import('../../serve/node.ts'))
  const { url } = await serve(app, { port: 0, hostname: '127.0.0.1' })
  await send({ kind: 'listening', url })
} catch (error) {
  await send({ kind: 'failed', text: describeError(error) })
  process.exit(1)
}
