import { realpathSync } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { Filter } from '../core/filter.ts'

export interface StaticFilesOptions {
  /** Path that the files appear under, such as `/assets`. */
  readonly at: string
  /** Folder with the files, such as `new URL('./public/', import.meta.url)`. Everything in it is public. */
  readonly from: URL
  /** Defaults to `no-cache`: browsers keep files, but ask every time whether they changed. */
  readonly cacheControl?: string
}

const TYPES: Readonly<Record<string, string>> = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
}

function findFolder(from: URL): string {
  try {
    return realpathSync(fileURLToPath(from))
  } catch (error) {
    throw new TypeError(`staticFiles() cannot read the folder ${String(from)}`, { cause: error })
  }
}

/** Splits a path into names of files. Undefined if one of them could mean anything else, or is hidden. */
function toNames(path: string): string[] | undefined {
  try {
    const names = path.split('/').map(decodeURIComponent)
    return names.some((name) => name === '' || name.startsWith('.') || /[/\\:\0]/.test(name)) ? undefined : names
  } catch {
    return undefined
  }
}

/** Opens a file inside the folder. Undefined if there is none, or if a link leads out of the folder. */
async function openInside(folder: string, names: readonly string[]): Promise<FileHandle | undefined> {
  try {
    const path = await realpath(join(folder, ...names))
    return path.startsWith(folder + sep) ? await open(path) : undefined
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ENAMETOOLONG') return undefined
    throw error
  }
}

/**
 * Serves the files of a folder. Hidden files, lists of a folder and links that lead out of it are answered with 404.
 * Routes come first, so a file never hides an action.
 */
export function staticFiles({ at, from, cacheControl = 'no-cache' }: StaticFilesOptions): Filter {
  if (!/^(\/[^/?#]+)+$/.test(at)) throw new TypeError(`staticFiles() expects a path such as /assets, not "${at}"`)
  const folder = findFolder(from)

  return async (request, next, target) => {
    const { pathname } = new URL(request.url)
    const isRead = request.method === 'GET' || request.method === 'HEAD'
    if (target || !isRead || !pathname.startsWith(`${at}/`)) return next(request)

    const names = toNames(pathname.slice(at.length + 1))
    const file = names && await openInside(folder, names)
    if (!file) return next(request)

    let isHandedOver = false
    try {
      const stats = await file.stat()
      if (!stats.isFile()) return await next(request)

      // Weak, because time and size say that the file is the same, not that every byte is.
      const etag = `W/"${stats.size.toString(36)}-${Math.trunc(stats.mtimeMs).toString(36)}"`
      const headers = new Headers({ etag, 'cache-control': cacheControl })
      const known = request.headers.get('if-none-match')?.split(',').map((tag) => tag.trim())
      if (known?.includes(etag) || known?.includes('*')) return new Response(null, { status: 304, headers })

      headers.set('content-type', TYPES[extname(pathname).toLowerCase()] ?? 'application/octet-stream')
      headers.set('content-length', String(stats.size))
      headers.set('x-content-type-options', 'nosniff')
      if (request.method === 'HEAD') return new Response(null, { headers })
      // Closes the file when it has been sent or the client has left.
      const content = Readable.toWeb(file.createReadStream()) as unknown as ReadableStream<Uint8Array<ArrayBuffer>>
      isHandedOver = true
      return new Response(content, { headers })
    } finally {
      if (!isHandedOver) await file.close()
    }
  }
}
