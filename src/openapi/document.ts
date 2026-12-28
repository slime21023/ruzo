import type { App, Operation } from '../core/app.ts'
import type { Media } from '../core/media.ts'
import { createComponents } from './components.ts'
import type { Components } from './components.ts'

export interface OpenApiConfig {
  readonly app: App
  readonly info: { readonly title: string; readonly version: string; readonly description?: string }
  readonly servers?: readonly { readonly url: string; readonly description?: string }[]
  /** One OpenAPI security scheme for each name given to `authenticated`. */
  readonly security?: Readonly<Record<string, object>>
}

interface ResponseObject {
  readonly description: string
  readonly content?: Readonly<Record<string, { readonly schema: unknown }>>
}

const PROBLEM: Media = {
  contentType: 'application/problem+json',
  schema: {
    type: 'object',
    required: ['title', 'status'],
    properties: {
      title: { type: 'string' },
      status: { type: 'integer' },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          required: ['message'],
          properties: { message: { type: 'string' }, path: { type: 'array', items: { type: 'string' } } },
        },
      },
    },
  },
}

/** Statuses the framework can answer with, which handlers therefore never declare. */
function automaticStatuses({ route, action }: Operation): number[] {
  const hasParams = Object.keys(route.path).length + Object.keys(route.query).length > 0
  return [
    ...(hasParams ? [400] : []),
    ...(action.access !== 'public' ? [401] : []),
    ...(action.policies.length > 0 ? [403] : []),
    ...(action.body ? [413, 415, 422] : []),
  ]
}

const describeStatus = (status: string): string => `Status ${status}`

function describeResponses(operation: Operation, components: Components): Record<string, ResponseObject> {
  const content = ({ contentType, schema }: Media) => ({ [contentType]: { schema: components.lift(schema) } })
  const responses: Record<string, ResponseObject> = {}
  for (const status of automaticStatuses(operation)) {
    responses[status] = { description: describeStatus(String(status)), content: content(PROBLEM) }
  }
  for (const [status, writer] of Object.entries(operation.action.returns)) {
    const media = writer.describe()
    // An action may also declare a status the framework uses; both bodies are then possible.
    const merged = { ...responses[status]?.content, ...(media ? content(media) : {}) }
    responses[status] = { description: describeStatus(status), ...(Object.keys(merged).length > 0 ? { content: merged } : {}) }
  }
  return responses
}

function describeOperation(operation: Operation, components: Components): object {
  const { name, controller, route, action } = operation
  const parameters = [
    ...Object.entries(route.path).map(([param, { jsonSchema }]) => ({ name: param, in: 'path', required: true, schema: jsonSchema })),
    ...Object.entries(route.query).map(([param, { jsonSchema }]) => ({ name: param, in: 'query', schema: jsonSchema })),
  ]
  const body = action.body?.describe()
  const { hidden: _hidden, ...doc } = action.doc
  return {
    operationId: name,
    tags: [controller],
    ...doc,
    ...(action.access === 'public' ? {} : { security: [{ [action.access]: [] }] }),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(body ? { requestBody: { required: true, content: { [body.contentType]: { schema: components.lift(body.schema) } } } } : {}),
    responses: describeResponses(operation, components),
  }
}

/** Describes an app as an OpenAPI 3.1 document. Loads every controller but never creates services. */
export async function openapi({ app, info, servers, security = {} }: OpenApiConfig): Promise<object> {
  const components = createComponents()
  const paths: Record<string, Record<string, object>> = {}
  const securitySchemes: Record<string, object> = {}

  for (const operation of await app.operations()) {
    const { name, route, action } = operation
    if (action.doc.hidden) continue
    if (action.access !== 'public') {
      const scheme = security[action.access]
      if (!scheme) throw new TypeError(`${name} uses "${action.access}", but security.${action.access} is not configured`)
      securitySchemes[action.access] = scheme
    }
    const path = route.pattern.replaceAll(/:([^/]+)/g, '{$1}')
    paths[path] = { ...paths[path], [route.method.toLowerCase()]: describeOperation(operation, components) }
  }
  return {
    openapi: '3.1.1',
    info,
    ...(servers ? { servers } : {}),
    paths,
    components: { schemas: components.schemas(), securitySchemes },
  }
}
