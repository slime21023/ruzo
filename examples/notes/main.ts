import { serve } from 'ruzo/serve'
import app from './app.ts'

const server = await serve(app, { port: Number(process.env.PORT ?? 3000) })

console.log(`Listening on ${server.url}`)
process.once('SIGTERM', () => void server.close())
