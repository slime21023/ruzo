import app from '../../../examples/projects/app.ts'

// #region snippet
import { serve } from 'ruzo/serve'

const server = await serve(app, { port: 3000, hostname: '127.0.0.1' })
console.log(server.url)
await server.close()
// #endregion snippet
