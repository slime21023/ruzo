import type { Filter } from '../core/filter.ts'
import { REQUEST_ID_HEADER } from './request-id.ts'

export interface AccessLogEntry {
  readonly time: string
  readonly method: string
  /** Without the query, which may contain secrets. */
  readonly path: string
  readonly status: number
  /** Controller and action, such as `projects.show`; missing when no route matched. */
  readonly action?: string
  /** Present with the `requestId` filter, in whichever order the two are listed. */
  readonly requestId?: string
  /** Milliseconds until the answer started. A streamed answer may go on for longer. */
  readonly duration: number
}

export interface AccessLogOptions {
  /** Defaults to one line of JSON on `console.log`. */
  readonly write?: (entry: AccessLogEntry) => void
}

/** Writes one entry for every answer. */
export const accessLog = ({ write = (entry) => console.log(JSON.stringify(entry)) }: AccessLogOptions = {}): Filter =>
  async (request, next, target) => {
    const time = new Date().toISOString()
    const start = performance.now()
    const response = await next(request)
    // The answer comes first: outside of `requestId`, the header of the request is what the client sent.
    const id = response.headers.get(REQUEST_ID_HEADER) ?? request.headers.get(REQUEST_ID_HEADER)

    write({
      time,
      method: request.method,
      path: new URL(request.url).pathname,
      status: response.status,
      ...(target ? { action: target.name } : {}),
      ...(id === null ? {} : { requestId: id }),
      duration: Math.round(performance.now() - start),
    })
    return response
  }
