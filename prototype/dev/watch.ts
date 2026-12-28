import { readdirSync, readFileSync, statSync, watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { join, relative, sep } from 'node:path'

const IGNORED = new Set(['node_modules', 'dist', 'coverage'])
const isIgnored = (name: string) => IGNORED.has(name) || name.startsWith('.')
const isSource = (name: string) => /\.([cm]?[jt]s|json)$/.test(name)
const SETTLE_MS = 60

/** Watches directories, never files: editors that save by replacing a file give it a new inode. */
export function watchSources(root: string, on: { touched(): void; settled(files: string[]): void }): () => void {
  const contents = new Map<string, string>()
  const watchers = new Map<string, FSWatcher>()
  const pending = new Set<string>()
  let timer: NodeJS.Timeout | undefined
  const read = (file: string) => { try { return readFileSync(file, 'utf8') } catch { return undefined } }

  const flush = () => {
    const changed: string[] = []
    for (const file of pending) {
      const now = read(file)
      if (now === contents.get(file)) continue // Touched, or written twice with the same text.
      if (now === undefined) contents.delete(file); else contents.set(file, now)
      changed.push(relative(root, file))
    }
    pending.clear()
    on.settled(changed)
  }
  const touch = (file: string) => { if (pending.size === 0) on.touched(); pending.add(file); clearTimeout(timer); timer = setTimeout(flush, SETTLE_MS) }

  // One recursive watch where the system offers it; on Linux Node emulates that, and would include node_modules.
  const native = process.platform !== 'linux'
  const scan = (directory: string, isNew: boolean) => {
    if (!native && !watchers.has(directory)) {
      const watcher = watch(directory, (_, name) => { if (name) seen(join(directory, name)) })
      watcher.on('error', () => {})
      watchers.set(directory, watcher)
    }
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      if (isIgnored(item.name)) continue
      const path = join(directory, item.name)
      if (item.isDirectory()) scan(path, isNew)
      else if (isSource(item.name)) { if (isNew) touch(path); else contents.set(path, read(path) ?? '') }
    }
  }
  const seen = (path: string) => {
    if (relative(root, path).split(sep).some(isIgnored)) return
    let isDirectory = false
    try { isDirectory = statSync(path).isDirectory() } catch {
      watchers.get(path)?.close(); watchers.delete(path)
      for (const file of contents.keys()) if (file.startsWith(path + sep)) touch(file)
    }
    if (isDirectory) { try { scan(path, true) } catch {} }
    else if (isSource(path)) touch(path)
  }
  scan(root, false)
  if (native) watchers.set(root, watch(root, { recursive: true }, (_, name) => { if (name) seen(join(root, name)) }))
  return () => { for (const watcher of watchers.values()) watcher.close() }
}
