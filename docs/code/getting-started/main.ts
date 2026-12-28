// main.ts
import { serve } from 'ruzo/serve'
import app from './app.ts'

const server = await serve(app, { port: 3000 })
process.once('SIGTERM', () => void server.close())
