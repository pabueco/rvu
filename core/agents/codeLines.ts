// Where an agent's lines are in a later version of the code, and in a diff.
import { clipChanges, parseDiffHunk, splitHunks } from '../domain/diffHunk'
import { mapLine, ownChanges } from '../domain/ownChanges'
import type { FileChange } from '../domain/prFiles'
import type { CommentPlace } from '../domain/types'
import type { CodeLines, LinesOrFile } from './references'

/** Where an agent's lines are in a later version: there, changed, or nothing can say. `path` is the file's name by then. */
export type LinesNow =
  ({ kind: 'lines' } & CodeLines) | { kind: 'changed'; path: string } | { kind: 'unknown'; path: string }

/** The changed file that has them. Lines from before the PR are in a renamed file under its old name. */
export const fileOfTarget = (target: LinesOrFile, files: readonly FileChange[]): FileChange | undefined =>
  files.find(
    ({ path, previousPath }) =>
      path === target.path || (target.kind === 'lines' && target.at === 'base' && previousPath === target.path),
  )

/** The lines clipped to the diff hunk they touch, so GitHub takes the comment. */
export function commentPlace({ at, start, end }: CodeLines, patch: string | null): CommentPlace {
  const side = at === 'head' ? 'new' : 'old'

  const numbersInRange = splitHunks(parseDiffHunk(patch)).map(({ lines }) =>
    lines
      .map(line => (side === 'new' ? line.newLine : line.oldLine))
      .filter((number): number is number => number !== null && number >= start && number <= end),
  )
  const numbers = numbersInRange.find(inHunk => inHunk.length > 0)
  if (!numbers) return { subject: 'file' }

  return { subject: 'lines', side, startSide: side, start: Math.min(...numbers), end: Math.max(...numbers) }
}

/** Where the lines are once these changes are made. */
export function linesAfter(lines: CodeLines, changes: readonly FileChange[]): LinesNow {
  const { start, end } = lines
  const file = changes.find(file => (file.previousPath ?? file.path) === lines.path)
  if (!file) return { ...lines, kind: 'lines' }

  const { path, patch, status } = file
  if (patch === null) {
    // Git has no patch for a file that was only renamed, and none for one that's binary or too large.
    return status === 'renamed' ? { ...lines, kind: 'lines', path } : { kind: 'unknown', path }
  }
  if (clipChanges(patch, 'old', start, end)) return { kind: 'changed', path }

  const movedTo = mapLine(start, { onlyOlder: [], onlyNewer: ownChanges(patch), anchors: [] })
  return { ...lines, kind: 'lines', path, start: movedTo, end: movedTo + end - start }
}
