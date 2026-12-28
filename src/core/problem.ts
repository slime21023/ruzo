import type { Issue } from './media.ts'

const TITLES = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  500: 'Internal Server Error',
} as const

export type ProblemStatus = keyof typeof TITLES

/** The answers Ruzo gives on its own, as RFC 9457 problem details. */
export function problem(status: ProblemStatus, errors?: readonly Issue[], headers?: Record<string, string>): Response {
  const body = { title: TITLES[status], status, ...(errors ? { errors } : {}) }
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'content-type': 'application/problem+json' },
  })
}
