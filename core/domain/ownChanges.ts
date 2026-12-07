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
  /** Lines both heads change alike, in order: what maps a line across. */
  anchors: Anchor[]
}

/** A line both heads add, or both remove, at its `at` in each head. */
export interface Anchor {
  kind: 'add' | 'del'
  olderAt: number
  newerAt: number
  /**
   * How many of `onlyOlder` and `onlyNewer` come before it in patch order. Removals at
   * the same `at` don't say which comes first, and only those after it are still to
   * count: the ones before are already in its `newerAt`.
   */
  olderOnlyBefore: number
  newerOnlyBefore: number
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

/** The most lines both sides change alike, in order though not always adjacent: a longest common subsequence. Null when too big to compare. */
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
      result.anchors.push({
        kind: olderLine.kind,
        olderAt: olderLine.at,
        newerAt: newerLine.at,
        olderOnlyBefore: result.onlyOlder.length,
        newerOnlyBefore: result.onlyNewer.length,
      })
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
  const anchor = diff.anchors.findLast(a => a.olderAt <= line)
  if (anchor?.kind === 'add' && anchor.olderAt === line) return anchor.newerAt

  const [olderFrom, newerFrom] = stepsTogetherAfter(anchor)
  // By patch order, as removals sharing the anchor's `at` can't say by position which side of it they are.
  const olderAfter = anchor ? diff.onlyOlder.slice(anchor.olderOnlyBefore) : diff.onlyOlder
  const newerAfter = anchor ? diff.onlyNewer.slice(anchor.newerOnlyBefore) : diff.onlyNewer

  // The older head's changes are in its own numbering, so they're counted directly: a
  // line it adds is missing from the newer head, and one it removes is still there. A
  // removed line sits just before its `at`, so one at `line` comes before it too.
  const olderOnly = olderAfter.filter(c => c.kind === 'add' && c.at < line).length
  const newerOnly = olderAfter.filter(c => c.kind === 'del' && c.at <= line).length
  let at = newerFrom + (line - olderFrom) - olderOnly + newerOnly

  // The newer head's are in its numbering, so they're walked in order, each one
  // before the line moving it down, or up for a line the newer head removes.
  let replaced = olderAfter.some(c => c.kind === 'add' && c.at === line)
  for (const change of newerAfter) {
    if (change.kind === 'del') {
      // One at `at` is the line itself, so what the newer head adds there replaces it.
      if (change.at === at) replaced = true
      if (change.at < at) at--
      continue
    }

    const stopAtReplacement = replaced && edge === 'start'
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
    anchors: diff.anchors.map(a => ({
      kind: a.kind,
      olderAt: a.newerAt,
      newerAt: a.olderAt,
      olderOnlyBefore: a.newerOnlyBefore,
      newerOnlyBefore: a.olderOnlyBefore,
    })),
  }
}

/**
 * The first older and newer lines after an anchor. A removed line isn't in either head,
 * so the heads step together from the line it sat before. Without one, from the start.
 */
function stepsTogetherAfter(anchor: Anchor | undefined): [number, number] {
  if (!anchor) return [1, 1]
  if (anchor.kind === 'del') return [anchor.olderAt, anchor.newerAt]
  return [anchor.olderAt + 1, anchor.newerAt + 1]
}

/** Whether two heads change a file the same way. A missing patch falls back to the blob. */
export function sameFileChanges(older: FileChange | undefined, newer: FileChange | undefined): boolean {
  if (!older && !newer) return true
  if (!older || !newer) return false

  // A removal's patch is the base's content, which says nothing about the head: no file is no file.
  if (older.status === 'removed' && newer.status === 'removed') return true

  // The same changes are the same lines in the same order, so this needs no interdiff, which gives up on big files.
  if (older.patch !== null && newer.patch !== null) {
    if (older.patch === newer.patch) return true

    const olderLines = ownChanges(older.patch)
    const newerLines = ownChanges(newer.patch)
    return olderLines.length === newerLines.length && olderLines.every((line, i) => sameLine(line, newerLines[i]!))
  }

  return older.blobSha === newer.blobSha
}

/** Whether two heads make the same changes to every file: the second only restacked the first. */
export function sameChanges(older: FileChange[], newer: FileChange[]): boolean {
  // Going by every path, previous ones included, makes a rename one side lacks count as a change.
  const fileAt = (files: FileChange[], path: string) => files.find(f => f.path === path || f.previousPath === path)

  const paths = new Set([...pathsOf(older), ...pathsOf(newer)])
  return [...paths].every(path => sameFileChanges(fileAt(older, path), fileAt(newer, path)))
}
