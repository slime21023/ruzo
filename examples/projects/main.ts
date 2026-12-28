import { mountOpenApi } from 'ruzo/openapi'
import { serve } from 'ruzo/serve'
import app from './app.ts'

const server = await serve(mountOpenApi(app, {
  path: '/openapi.json',
  enabled: process.env.OPENAPI === 'on',
  document: () => import('./openapi.json', { with: { type: 'json' } }).then((module) => module.default),
}), { port: Number(process.env.PORT ?? 3000) })

console.log(`Listening on ${server.url}`)
process.once('SIGTERM', () => void server.close())
