import type { OpenApiConfig } from 'ruzo/openapi'
import app from './app.ts'

export default {
  app,
  info: { title: 'Projects API', version: '1.0.0' },
  security: { user: { type: 'http', scheme: 'bearer' } },
} satisfies OpenApiConfig
