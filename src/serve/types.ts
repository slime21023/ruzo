export interface ServeOptions {
  /** Defaults to 3000. Use 0 to let the system choose. */
  readonly port?: number
  readonly hostname?: string
}

export interface Server {
  readonly url: string
  /** Stops accepting connections and resolves when the running requests are done. */
  close(): Promise<void>
}

export interface Fetchable {
  readonly fetch: (request: Request) => Promise<Response>
  /** Runs before the server accepts connections; when it fails, so does `serve`. */
  readonly ready?: () => Promise<void>
}
