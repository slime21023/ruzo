import type { App, Call } from 'ruzo'

export interface SendOptions {
  readonly user?: string
  readonly json?: unknown
  readonly headers?: Readonly<Record<string, string>>
}

/** Sends a Call from the route table to an app, without a server. */
export async function send(app: App, { method, url }: Call, { user, json, headers }: SendOptions = {}) {
  const response = await app.fetch(new Request(`http://test${url}`, {
    method,
    headers: {
      ...(user === undefined ? {} : { authorization: `Bearer ${user}` }),
      ...(json === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(json === undefined ? {} : { body: JSON.stringify(json) }),
  }))
  const text = await response.text()
  return { status: response.status, headers: response.headers, body: text === '' ? undefined : JSON.parse(text) as unknown }
}
