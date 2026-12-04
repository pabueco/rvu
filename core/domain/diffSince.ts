// A file's diff since the starting point: which versions of it to read, and the patch between them.
import { structuredPatch, type StructuredPatchHunk } from 'diff'
import type { Compared } from './changeUnderThread'
import { sameFile, type FileChange } from './prFiles'

/** Where each of the four versions has the file, as `<commit>:<path>`, or null where it has none. */
export interface FileVersions {
  oldBase: string | null
  oldHead: string | null
  newBase: string | null
  newHead: string | null
}

/** The file at `path` (its newer name) in each version. Null when the older side didn't change it, so its diff since is its patch now. */
export function fileVersions(
  path: string,
  older: Compared,
  newer: Compared,
  heads: { from: string; to: string },
): FileVersions | null {
  const newerFile = newer.files.find(file => file.path === path)
  const olderFile = older.files.find(file =>
    newerFile ? sameFile(file, newerFile) : file.path === path || file.previousPath === path,
  )
  if (!olderFile) return null

  // A side that didn't touch the file has it unchanged at its base.
  const newBasePath = newerFile ? (newerFile.previousPath ?? path) : path

  return {
    oldBase: olderFile.status === 'added' ? null : `${older.base}:${olderFile.previousPath ?? olderFile.path}`,
    oldHead: olderFile.status === 'removed' ? null : `${heads.from}:${olderFile.path}`,
    newBase: newerFile?.status === 'added' ? null : `${newer.base}:${newBasePath}`,
    newHead: newerFile?.status === 'removed' ? null : `${heads.to}:${path}`,
  }
}

export type DiffSince =
  /** The old head's changes laid onto the new base, then diffed against the new head: only what the base moving doesn't explain. */
  | { kind: 'own'; patch: string; old: string; new: string }
  /** They didn't apply cleanly, so this is the old head against the new one, and base changes may show (spec §2). */
  | { kind: 'plain'; patch: string; old: string; new: string }

/** `merged` is null when the old changes didn't apply cleanly onto the new base. */
export function diffSince(texts: { merged: string | null; oldHead: string; newHead: string }): DiffSince {
  if (texts.merged === null) {
    return { kind: 'plain', patch: hunksBetween(texts.oldHead, texts.newHead), old: texts.oldHead, new: texts.newHead }
  }

  return { kind: 'own', patch: hunksBetween(texts.merged, texts.newHead), old: texts.merged, new: texts.newHead }
}

/**
 * The file as its diff since shows it: that patch and its counts. A file the older side added
 * has the older side's text on the left, so it shows as modified. Null when nothing differs.
 */
export function sinceFile(file: FileChange, since: DiffSince): FileChange | null {
  if (!since.patch) return null

  const lines = since.patch.split('\n')
  const status = file.status === 'added' && since.old !== '' ? 'modified' : file.status

  return {
    ...file,
    status,
    additions: lines.filter(line => line.startsWith('+')).length,
    deletions: lines.filter(line => line.startsWith('-')).length,
    patch: since.patch,
  }
}

export const BASE_CHANGES_NOTE = 'The earlier changes don’t apply cleanly onto the new base, so base changes may show.'

/** The hunks only, as git writes them and `FileChange.patch` holds them. */
function hunksBetween(oldText: string, newText: string): string {
  const { hunks } = structuredPatch('a', 'b', oldText, newText, undefined, undefined, { context: 3 })

  return hunks.map(formatHunk).join('\n')
}

function formatHunk(hunk: StructuredPatchHunk): string {
  // A side with no lines is placed at the line before, as git does.
  const oldStart = hunk.oldLines === 0 ? hunk.oldStart - 1 : hunk.oldStart
  const newStart = hunk.newLines === 0 ? hunk.newStart - 1 : hunk.newStart
  const header = `@@ -${range(oldStart, hunk.oldLines)} +${range(newStart, hunk.newLines)} @@`

  return [header, ...hunk.lines].join('\n')
}

/** Git leaves out a count of one. */
const range = (start: number, lines: number) => (lines === 1 ? `${start}` : `${start},${lines}`)
