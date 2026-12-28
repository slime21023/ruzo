/** One reason why the app cannot run. */
export interface Problem {
  readonly title: string
  /** What is wrong, as short as possible. */
  readonly summary: string
  /** The whole message, when the summary leaves something out. */
  readonly details?: string
  readonly location?: Location
}

export interface Location {
  /** Relative to the directory in which `ruzo dev` runs. */
  readonly file: string
  readonly line: number
  readonly column: number
}
