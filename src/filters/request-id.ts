import type { Filter } from '../core/filter.ts'
import { copyResponse } from './copy-response.ts'

export const REQUEST_ID_HEADER = 'x-request-id'

/**
 * Gives every request a new id in the `x-request-id` header of both the request and the answer.
 * An id sent by the client is replaced, since anyone could choose it.
 */
export const requestId = (): Filter => async (request, next) => {
  const id = crypto.randomUUID()
  const headers = new Headers(request.headers)
  headers.set(REQUEST_ID_HEADER, id)

  const response = copyResponse(await next(new Request(request, { headers })))
  response.headers.set(REQUEST_ID_HEADER, id)
  return response
}
