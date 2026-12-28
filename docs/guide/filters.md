# Filters

`ruzo/filters` contains the filters that most services need:

```ts
import { accessLog, cors, requestId, securityHeaders } from 'ruzo/filters'

export default createApp({
  routes,
  controllers,
  services,
  filters: [
    requestId(),
    accessLog(),
    securityHeaders(),
    cors({ origins: ['https://app.example'] }),
  ],
})
```

They run for every request, also without a matching route. The first one is the outermost. To write your own, see [Extending](./extending#filters).

## CORS

`cors` lets scripts on other sites read your answers.

| Option | Meaning |
| --- | --- |
| `origins` | A list such as `['https://app.example']`, or `'*'` for every site |
| `credentials` | Whether browsers may send cookies; not possible with `'*'` |
| `exposedHeaders` | Response headers that scripts may read, such as `['x-request-id']` |
| `maxAge` | Seconds a browser may remember a preflight; 600 by default |

Preflights are answered with the methods in the route table, so there is no list of methods to maintain. An origin that could never match, such as one with a trailing slash, is an error when the filter is created.

CORS does not protect an API. It only decides which sites may read answers in a browser; requests from anywhere still reach your actions. Use [authentication and policies](./actions) to decide who may call them.

## Request id

`requestId` puts a new id into the `x-request-id` header of the request and the answer, and replaces one sent by the client. Actions and `onError` read it from the request:

```ts
const Traced = Public.load(({ request }) => ({ requestId: request.headers.get('x-request-id') }))
```

## Access log

`accessLog` writes one line of JSON for every answer:

```json
{"time":"2026-12-28T06:00:00.000Z","method":"GET","path":"/projects/1","status":200,"action":"projects.show","requestId":"…","duration":3}
```

The query is left out because it may contain secrets. `duration` ends when the answer starts, so it does not cover the rest of a stream. Pass `write` to use your own logger:

```ts
accessLog({ write: (entry) => logger.info(entry) })
```

## Security headers

`securityHeaders` adds what [OWASP recommends for REST APIs](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html#security-headers) unless the action sets the header itself:

| Header | Value |
| --- | --- |
| `cache-control` | `no-store` |
| `content-security-policy` | `frame-ancestors 'none'` |
| `strict-transport-security` | `max-age=63072000; includeSubDomains` |
| `x-content-type-options` | `nosniff` |
| `x-frame-options` | `DENY` |

Pass another value, or `false` to leave a header out:

```ts
securityHeaders({ 'strict-transport-security': false })
```

Browsers remember `strict-transport-security` for two years and then refuse plain HTTP for the host and its subdomains. Leave it out if any of them still needs HTTP.

## Not included

Compression and rate limits usually belong to the proxy in front of the service. A rate limit also needs the address of the client, which a standard `Request` does not contain.
