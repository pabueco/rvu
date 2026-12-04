// What a PR itself changes in a file, apart from what its base brings, and how two heads of it differ.
import { parseDiffHunk } from './diffHunk'
import { pathsOf, type FileChange } from './prFiles'

/** A line the PR adds or removes. `at` is its line in the head's file; a removed line takes the head line it sat before. */
export interface ChangedLine {
  kind: 'add' | 'del'
  text: string
  at: number
}

/** How one head's own changes to a file differ from another's. Positions of `onlyOlder` are in the older head's file, of `onlyNewer` in the newer's. */
export interface Interdiff {
  onlyOlder: ChangedLine[]
  onlyNewer: ChangedLine[]
  /** Matched lines as [older at, newer at], in order: what maps a line across. */
  anchors: Array<[number, number]>
}

/** Past this many table cells, comparing two heads' lines costs more than it's worth. */
export const MAX_INTERDIFF_CELLS = 4_000_000

/**
 * The added and removed lines of a patch. Context lines are left out: a restack moves
 * the base under the PR, which changes them without the author changing anything.
 */
export function ownChanges(patch: string): ChangedLine[] {
  const changed: ChangedLine[] = []
  // GitHub's patches carry context before every change past a file's first lines,
  // so the head line before a removed one has always been seen.
  let nextHeadLine = 1

  for (const line of parseDiffHunk(patch)) {
    if (line.type === 'del') changed.push({ kind: 'del', text: line.text, at: nextHeadLine })
    if (line.newLine === null) continue

    if (line.type === 'add') changed.push({ kind: 'add', text: line.text, at: line.newLine })
    nextHeadLine = line.newLine + 1
  }

  return changed
}

const sameLine = (a: ChangedLine, b: ChangedLine) => a.kind === b.kind && a.text === b.text

/** The longest run of lines both sides change alike, as a longest common subsequence. Null when too big to compare. */
export function interdiff(older: ChangedLine[], newer: ChangedLine[]): Interdiff | null {
  if (older.length * newer.length > MAX_INTERDIFF_CELLS) return null

  // common[i][j] is how many lines older[i..] and newer[j..] have in common, kept flat.
  const width = newer.length + 1
  const common = new Uint32Array((older.length + 1) * width)
  const inCommon = (i: number, j: number) => common[i * width + j]!

  for (let i = older.length - 1; i >= 0; i--) {
    for (let j = newer.length - 1; j >= 0; j--) {
      common[i * width + j] = sameLine(older[i]!, newer[j]!)
        ? inCommon(i + 1, j + 1) + 1
        : Math.max(inCommon(i + 1, j), inCommon(i, j + 1))
    }
  }

  const result: Interdiff = { onlyOlder: [], onlyNewer: [], anchors: [] }
  let i = 0
  let j = 0
  while (i < older.length && j < newer.length) {
    const olderLine = older[i]!
    const newerLine = newer[j]!

    if (sameLine(olderLine, newerLine)) {
      result.anchors.push([olderLine.at, newerLine.at])
      i++
      j++
    } else if (inCommon(i + 1, j) >= inCommon(i, j + 1)) {
      result.onlyOlder.push(olderLine)
      i++
    } else {
      result.onlyNewer.push(newerLine)
      j++
    }
  }
  result.onlyOlder.push(...older.slice(i))
  result.onlyNewer.push(...newer.slice(j))

  return result
}

/**
 * Where a line of the older head is in the newer one: counted from the nearest anchor
 * before it, past the lines between that only one head has. A line the newer head
 * replaced maps to the start of what took its place, or with `end` to the line just
 * past it, so a region mapped by both its ends covers the replacement.
 */
export function mapLine(line: number, diff: Interdiff, edge: 'start' | 'end' = 'start'): number {
  const [olderAnchor, newerAnchor] = diff.anchors.findLast(([olderAt]) => olderAt <= line) ?? [0, 0]
  if (olderAnchor === line) return newerAnchor

  // The older head's changes are in its own numbering, so they're counted directly: a
  // line it adds is missing from the newer head, and one it removes is still there. A
  // removed line sits just before its `at`, so one at `line` comes before it too.
  const olderOnly = diff.onlyOlder.filter(c => c.kind === 'add' && c.at > olderAnchor && c.at < line).length
  const newerOnly = diff.onlyOlder.filter(c => c.kind === 'del' && c.at > olderAnchor && c.at <= line).length
  let at = newerAnchor + (line - olderAnchor) - olderOnly + newerOnly

  // The newer head's are in its numbering, so they're walked in order, each one
  // before the line moving it down, or up for a line the newer head removes.
  const replaced = diff.onlyOlder.some(c => c.kind === 'add' && c.at === line)
  const stopAtReplacement = replaced && edge === 'start'
  for (const change of diff.onlyNewer) {
    if (change.at <= newerAnchor) continue

    if (change.kind === 'del') {
      if (change.at < at) at--
      continue
    }

    const isBefore = stopAtReplacement ? change.at < at : change.at <= at
    if (!isBefore) break
    at++
  }

  return at
}

/** The same interdiff seen from the newer head, to map its lines back to the older one. */
export function reversed(diff: Interdiff): Interdiff {
  return {
    onlyOlder: diff.onlyNewer,
    onlyNewer: diff.onlyOlder,
    anchors: diff.anchors.map(([olderAt, newerAt]) => [newerAt, olderAt]),
  }
}

/** Whether two heads change a file the same way. A missing patch falls back to the blob. */
export function sameFileChanges(older: FileChange | undefined, newer: FileChange | undefined): boolean {
  if (!older && !newer) return true
  if (!older || !newer) return false

  if (older.patch !== null && newer.patch !== null) {
    const diff = interdiff(ownChanges(older.patch), ownChanges(newer.patch))
    return diff !== null && diff.onlyOlder.length === 0 && diff.onlyNewer.length === 0
  }

  return older.blobSha === newer.blobSha
}

/** Whether two heads make the same changes to every file: the second only restacked the first. */
export function sameChanges(older: FileChange[], newer: FileChange[]): boolean {
  // Going by every path, previous ones included, makes a rename one side lacks count as a change.
  const fileAt = (files: FileChange[], path: string) =>
    files.find(f => f.path === path || f.previousPath === path)

  const paths = new Set([...pathsOf(older), ...pathsOf(newer)])
  return [...paths].every(path => sameFileChanges(fileAt(older, path), fileAt(newer, path)))
}
