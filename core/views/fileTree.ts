import type { SeenState } from '../domain/fileSeen'
import type { FileChange } from '../domain/prFiles'

/** A folder's files, named by the whole path to it, so nested folders don't add levels. */
export interface FileGroup {
  /** Empty for files at the root. */
  dir: string
  files: FileChange[]
}

export interface FileGroupOptions {
  /** Matched against the whole path, ignoring case. */
  filter: string
  hideSeen: boolean
  seenOf: (file: FileChange) => SeenState
  /** Stays listed even if it's seen and seen files are hidden, so marking it doesn't pull it away. */
  keepPath: string | null
}

export const dirOf = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Folders in path order, with root files last, as in a file explorer. */
export function fileGroups(files: FileChange[], { filter, hideSeen, seenOf, keepPath }: FileGroupOptions): FileGroup[] {
  const query = filter.trim().toLowerCase()
  const shown = files.filter(file =>
    (!query || file.path.toLowerCase().includes(query))
    && (!hideSeen || file.path === keepPath || seenOf(file) !== 'seen'))
  const byDir = new Map<string, FileChange[]>()
  for (const file of shown) {
    const dir = dirOf(file.path)
    byDir.set(dir, [...byDir.get(dir) ?? [], file])
  }
  return [...byDir]
    .sort(([a], [b]) => (a === '' ? 1 : 0) - (b === '' ? 1 : 0) || a.localeCompare(b))
    .map(([dir, groupFiles]) => ({ dir, files: groupFiles.sort((a, b) => a.path.localeCompare(b.path)) }))
}

/** The files on screen, in order, for moving through them with the keyboard. */
export function visibleFiles(groups: FileGroup[], isCollapsed: (dir: string) => boolean): FileChange[] {
  return groups.flatMap(group => group.dir && isCollapsed(group.dir) ? [] : group.files)
}

export function seenProgress(files: FileChange[], seenOf: (file: FileChange) => SeenState) {
  return { seen: files.filter(file => seenOf(file) === 'seen').length, total: files.length }
}
