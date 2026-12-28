import { readFileSync, readdirSync, statSync, watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { isEnvFile } from '../env-file.ts'

const IGNORED_NAMES = new Set(['node_modules', 'dist', 'coverage'])
/** Editors and formatters often write a file several times in a row. */
const QUIET_MS = 60

export interface SourceListener {
  /** Something was saved. It is not known yet whether any content changed. */
  readonly onTouch: () => void
  /** The files whose content changed, which may be none. */
  readonly onSettled: (changed: readonly string[]) => void
}

export interface Sources {
  /** Compares the directory with what is known, because notifications can be late, or missing as in WSL. */
  check(): void
  close(): void
}

interface Snapshot {
  readonly stamp: string
  readonly content: string
}

const isIgnored = (name: string): boolean => name.startsWith('.') || IGNORED_NAMES.has(name)
const isSource = (name: string): boolean => /\.(?:[cm]?[jt]s|json)$/.test(name)
const isEnvFileIn = (root: string, path: string): boolean => dirname(path) === root && isEnvFile(basename(path))

function readStamp(path: string): string | undefined {
  const stats = statSync(path, { throwIfNoEntry: false })
  return stats && `${stats.mtimeMs}:${stats.size}:${stats.ino}`
}

/** Returns undefined for a file that is gone or, as Windows does during a save, cannot be read for a moment. */
function readSnapshot(path: string): Snapshot | undefined {
  try {
    const stamp = readStamp(path) // Taken first, so a write in between is noticed by the next check.
    return stamp === undefined ? undefined : { stamp, content: readFileSync(path, 'utf8') }
  } catch {
    return undefined
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Watches the source files below a directory, and `.env` in it. It watches directories rather than files, because many
 * editors save by putting a new file in place of the old one, and a watcher of the old file would then see nothing more.
 */
export function watchSources(root: string, { onTouch, onSettled }: SourceListener): Sources {
  const known = new Map<string, Snapshot>()
  const watchers = new Map<string, FSWatcher>()
  const touched = new Set<string>()
  let quiet: NodeJS.Timeout | undefined

  const settle = (): void => {
    const changed: string[] = []
    for (const path of touched) {
      const before = known.get(path)
      const now = readSnapshot(path)
      if (now) known.set(path, now)
      else known.delete(path)
      if (now?.content !== before?.content) changed.push(relative(root, path))
    }
    touched.clear()
    onSettled(changed)
  }

  const touch = (path: string): void => {
    const isFirst = touched.size === 0
    touched.add(path)
    clearTimeout(quiet)
    quiet = setTimeout(settle, QUIET_MS)
    if (isFirst) onTouch()
  }

  const addWatcher = (directory: string, recursive: boolean): void => {
    if (watchers.has(directory)) return
    // Some drives cannot be watched, and Windows reports an error when the directory is deleted. Neither stops
    // `ruzo dev`, because check() finds the same changes a little later.
    try {
      const watcher = watch(directory, { recursive }, (_event, name) => { if (name !== null) notice(join(directory, name)) })
      watcher.on('error', () => closeWatcher(directory))
      watchers.set(directory, watcher)
    } catch {
      return
    }
  }

  const closeWatcher = (directory: string): void => {
    watchers.get(directory)?.close()
    watchers.delete(directory)
  }

  // Node.js emulates recursive watching on Linux and would include node_modules, so each directory gets its own there.
  const isRecursive = process.platform !== 'linux'

  const scan = (directory: string, onFile: (path: string) => void): void => {
    if (!isRecursive) addWatcher(directory, false)
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (!entry.isDirectory() && isEnvFileIn(root, path)) onFile(path)
      if (isIgnored(entry.name)) continue
      if (entry.isDirectory()) scan(path, onFile)
      else if (isSource(entry.name)) onFile(path)
    }
  }

  const notice = (path: string): void => {
    if (isEnvFileIn(root, path) && !isDirectory(path)) {
      touch(path)
      return
    }
    if (relative(root, path).split(sep).some(isIgnored)) return
    if (isDirectory(path)) {
      try {
        scan(path, touch)
      } catch {
        // Deleted while it was read; its own notification follows.
      }
      return
    }
    closeWatcher(path) // Does nothing unless the path was a directory.
    for (const file of known.keys()) if (file.startsWith(path + sep)) touch(file)
    if (isSource(path)) touch(path)
  }

  if (isRecursive) addWatcher(root, true)
  scan(root, (path) => {
    const snapshot = readSnapshot(path)
    if (snapshot) known.set(path, snapshot)
  })

  return {
    check() {
      const present = new Set<string>()
      try {
        scan(root, (path) => {
          present.add(path)
          if (readStamp(path) !== known.get(path)?.stamp) touch(path)
        })
      } catch {
        // A directory was deleted while it was read. Touching the files not reached yet is harmless.
      }
      for (const path of known.keys()) if (!present.has(path)) touch(path)
    },
    close() {
      clearTimeout(quiet)
      for (const watcher of watchers.values()) watcher.close()
      watchers.clear()
    },
  }
}
