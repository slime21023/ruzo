import { describeValue } from '../core/describe-value.ts'
import { refuseForged } from './cross-origin.ts'

export interface CookieSessionOptions {
  /** Signs the cookie: at least 32 random characters. To replace it, list the new one first and keep the old one for a while. */
  readonly secret: string | readonly string[]
  /** Seconds until the user has to sign in again. */
  readonly maxAge: number
  /** Name of the cookie. Change it when the shape of the session changes. Defaults to `session`. */
  readonly name?: string
}

/** Headers for a Result. */
export type SetCookie = { readonly 'set-cookie': string }

export interface CookieSession<T extends object> {
  /** The session, or undefined when it is missing, changed or expired. Answers 403 when another site sent a form. */
  read(request: Request): Promise<T | undefined>
  /** Headers that start a session. Everyone with access to the browser can read the value, but not change it. */
  write(request: Request, value: T): Promise<SetCookie>
  /** Headers that end the session in this browser. */
  clear(): SetCookie
}

const MIN_SECRET_LENGTH = 32
/** Browsers drop larger cookies without a word. */
const MAX_COOKIE_BYTES = 4096
const COOKIE_NAME = /^[\w!#$%&'*+.^`|~-]+$/
const HMAC = { name: 'HMAC', hash: 'SHA-256' }

const encoder = new TextEncoder()
const toBase64Url = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0))

function readCookie(request: Request, name: string): string | undefined {
  const cookies = (request.headers.get('cookie') ?? '').split(';').map((cookie) => cookie.trim())
  return cookies.find((cookie) => cookie.startsWith(`${name}=`))?.slice(name.length + 1)
}

function assertOptions(secrets: readonly unknown[], maxAge: unknown, name: string): void {
  if (secrets.length === 0 || secrets.some((secret) => typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH)) {
    throw new TypeError(`cookieSession() needs a secret of at least ${MIN_SECRET_LENGTH} characters`)
  }
  if (!(Number.isInteger(maxAge) && Number(maxAge) > 0)) throw new TypeError(`cookieSession() expects maxAge in whole seconds, not ${String(maxAge)}`)
  if (!COOKIE_NAME.test(name)) throw new TypeError(`"${name}" cannot name a cookie`)
}

/**
 * Keeps who is signed in in a signed cookie, so the server stores nothing.
 * Signing out removes the cookie but cannot revoke a copy of it. If you need that, keep only an id here.
 */
export function cookieSession<T extends object>({ secret, maxAge, name = 'session' }: CookieSessionOptions): CookieSession<T> {
  const secrets = [secret].flat()
  assertOptions(secrets, maxAge, name)
  let importing: Promise<readonly CryptoKey[]> | undefined
  const getKeys = () => importing ??= Promise.all(secrets.map((text) =>
    crypto.subtle.importKey('raw', encoder.encode(text), HMAC, false, ['sign', 'verify'])))

  // The name is signed too, so that one cookie cannot be used in place of another with the same secret.
  const signedText = (payload: string) => encoder.encode(`${name}.${payload}`)
  const setCookie = (value: string, age: number): SetCookie =>
    ({ 'set-cookie': `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax` })

  const verify = async (cookie: string): Promise<{ value: T; expires: number } | undefined> => {
    const [payload = '', signature = ''] = cookie.split('.')
    try {
      const bytes = fromBase64Url(signature)
      const results = await Promise.all((await getKeys()).map((key) => crypto.subtle.verify('HMAC', key, bytes, signedText(payload))))
      if (!results.includes(true)) return undefined
    } catch {
      return undefined // Not Base64, so not a signature of ours.
    }
    return JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as { value: T; expires: number }
  }

  return {
    async read(request) {
      const cookie = readCookie(request, name)
      const session = cookie === undefined ? undefined : await verify(cookie)
      if (!session || session.expires <= Date.now()) return undefined
      refuseForged(request)
      return session.value
    },

    async write(request, value) {
      if (typeof value !== 'object' || value === null) throw new TypeError(`A session must be an object, not ${describeValue(value)}`)
      refuseForged(request) // Otherwise another site could sign the user in to an account of its own.
      const payload = toBase64Url(encoder.encode(JSON.stringify({ value, expires: Date.now() + maxAge * 1000 })))
      const [key] = await getKeys()
      if (!key) throw new TypeError('cookieSession() has no secret')
      const signature = await crypto.subtle.sign('HMAC', key, signedText(payload))
      const cookie = `${payload}.${toBase64Url(new Uint8Array(signature))}`
      if (name.length + cookie.length > MAX_COOKIE_BYTES) {
        throw new TypeError(`The session is too large for a cookie of ${MAX_COOKIE_BYTES} bytes; keep only an id in it`)
      }
      return setCookie(cookie, maxAge)
    },

    clear: () => setCookie('', 0),
  }
}
