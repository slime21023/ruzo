// Runs in a child process: loads the app exactly as the CLI does, serves it, and reports to the parent.
import { pathToFileURL } from 'node:url'
import type { Message } from './types.ts'

const send = (message: Message): Promise<void> => new Promise((done) => {
  if (process.send) process.send(message, undefined, undefined, () => done())
  else done()
})
const describe = (error: unknown): string => error instanceof Error ? error.stack ?? error.message : String(error)

process.on('disconnect', () => process.exit()) // The parent is gone; never outlive it.
process.on('uncaughtExceptionMonitor', (error) => { void send({ kind: 'failed', text: describe(error) }) })

const entry = process.argv[2] ?? 'app.ts'
try {
  const { default: app } = await import(pathToFileURL(entry).href)
  if (typeof app?.fetch !== 'function' || typeof app.ready !== 'function') throw new Error(`${entry} must export default createApp(...)`)
  const { serve } = await import('ruzo/serve')
  const server = await serve(app, { port: 0, hostname: '127.0.0.1' })
  await send({ kind: 'listening', url: server.url })
} catch (error) {
  await send({ kind: 'failed', text: describe(error) })
  process.exit(1)
}
