// What each push after a code comment did to the lines it's on, for re-reviewing a thread.
import { interdiff, mapLine, ownChanges, reversed, sameChanges, type ChangedLine, type Interdiff } from './ownChanges'
import type { FileChange } from './prFiles'
import type { ThreadView } from './threadView'
import type { TimelineItem } from './threadTimeline'

/** A head's own changes, and the commit they're counted from. */
export interface Compared {
  base: string
  files: FileChange[]
}

export interface LineRegion {
  start: number
  end: number
}

/** What one push marker in a thread did to the code under it. */
export type StepVerdict =
  | { kind: 'changed'; hunk: string } // a unified hunk of what changed near the lines, for DetailDiffHunk
  | { kind: 'unchanged' }
  | { kind: 'restacked' } // the push made no change of its own anywhere in the PR
  | { kind: 'unknown' } // too big, or the file's patch is missing
  | { kind: 'unavailable'; reason: string } // a compare failed, e.g. a commit GitHub no longer has

/** One push marker: the head before it and after it. */
export interface PushStep {
  key: string
  before: string
  after: string
  at: string
}

/** Every push left the code alone and at least one only restacked: GitHub's outdated flag says nothing. */
export function restackOnly(verdicts: Iterable<StepVerdict>): boolean {
  const kinds = [...verdicts].map(verdict => verdict.kind)
  return kinds.includes('restacked') && kinds.every(kind => kind === 'unchanged' || kind === 'restacked')
}

export const RESTACK_REASON = 'Outdated by a restack: the code here didn’t change.'

/** The thread's reason, unless it's Addressed? only because a restack outdated it. */
export function stateReason(view: Pick<ThreadView, 'state' | 'reason' | 'thread'>, verdicts: Iterable<StepVerdict>) {
  const byRestack = view.state === 'addressed' && view.thread.isOutdated && restackOnly(verdicts)
  return byRestack ? RESTACK_REASON : view.reason
}

/** Lines this close to a thread's own count as under it. */
export const NEAR_LINES = 3

/** The thread's push markers in order, each from the head before it, starting at the comment's commit. */
export function pushSteps(timeline: TimelineItem[], commentCommit: string): PushStep[] {
  const steps: PushStep[] = []
  let before = commentCommit

  for (const item of timeline) {
    if (item.kind !== 'pushes' || !item.commit) continue

    steps.push({ key: item.key, before, after: item.commit, at: item.at })
    before = item.commit
  }

  return steps
}

/** Walks the steps, carrying the thread's lines forward, and says what each did to them. */
export function changesUnderThread(
  path: string,
  region: LineRegion,
  steps: Array<{ step: PushStep; older: Compared; newer: Compared }>,
): Map<string, StepVerdict> {
  const verdicts = new Map<string, StepVerdict>()
  let lines = region

  for (const { step, older, newer } of steps) {
    const diff = fileInterdiff(path, older, newer)
    verdicts.set(step.key, stepVerdict(older, newer, diff, lines))

    // Without a diff there's nothing to move the lines by, so they stay where they were.
    // Only the PR's own changes move them: base lines a restack adds above them go unseen.
    if (diff) lines = mapRegion(lines, diff)
  }

  return verdicts
}

function stepVerdict(older: Compared, newer: Compared, diff: Interdiff | null, lines: LineRegion): StepVerdict {
  if (sameChanges(older.files, newer.files)) return { kind: 'restacked' }
  if (!diff) return { kind: 'unknown' }

  const hunk = hunkNear(diff, lines)
  return hunk === null ? { kind: 'unchanged' } : { kind: 'changed', hunk }
}

/** The lines carried from the older head to the newer by the PR's own changes to the file. Null when that can't be told. */
export function carryLines(path: string, lines: LineRegion, older: Compared, newer: Compared): LineRegion | null {
  const diff = fileInterdiff(path, older, newer)
  return diff && mapRegion(lines, diff)
}

/** How the file's own changes differ between the two heads. Null when that can't be told. */
function fileInterdiff(path: string, older: Compared, newer: Compared): Interdiff | null {
  const olderChanges = ownChangesTo(path, older)
  const newerChanges = ownChangesTo(path, newer)
  if (!olderChanges || !newerChanges) return null

  return interdiff(olderChanges, newerChanges)
}

/** The PR's own changes to the file at one head. Null when its patch is missing. */
function ownChangesTo(path: string, compared: Compared): ChangedLine[] | null {
  const file = compared.files.find(f => f.path === path || f.previousPath === path)
  // Without the file, the PR doesn't change it at this head.
  if (!file) return []
  if (file.patch === null) return null

  return ownChanges(file.patch)
}

const mapRegion = (region: LineRegion, diff: Interdiff): LineRegion => ({
  start: mapLine(region.start, diff),
  end: mapLine(region.end, diff, 'end'),
})

/** A removed line sits just before head line `at`, so on the other side it goes right after the line before that. */
const placeRemoved = (at: number, diff: Interdiff) => mapLine(at - 1, diff) + 1

/** A line of the hunk, at its position in the side it's shown on. */
interface HunkLine {
  text: string
  at: number
}

/** A unified hunk of what changed near the lines, or null when nothing did. */
function hunkNear(diff: Interdiff, lines: LineRegion): string | null {
  const newerLines = mapRegion(lines, diff)
  const olderNear = nearRuns(diff.onlyOlder, lines)
  const newerNear = nearRuns(diff.onlyNewer, newerLines)
  if (!olderNear.length && !newerNear.length) return null

  // A line one head adds and the other doesn't is gone from the other, and the
  // other way round for removals, so each shows on the side it's missing from.
  const removed = [
    ...olderNear.filter(l => l.kind === 'add').map(l => ({ text: l.text, at: l.at })),
    ...newerNear.filter(l => l.kind === 'del').map(l => ({ text: l.text, at: placeRemoved(l.at, reversed(diff)) })),
  ]
  const added = [
    ...newerNear.filter(l => l.kind === 'add').map(l => ({ text: l.text, at: l.at })),
    ...olderNear.filter(l => l.kind === 'del').map(l => ({ text: l.text, at: placeRemoved(l.at, diff) })),
  ]

  return unifiedHunk(removed, added, lines.start, newerLines.start)
}

/**
 * The changed lines in or near the region, each with the rest of its run of
 * adjacent lines, so a rewritten block shows whole rather than cut off at the edge.
 */
function nearRuns(changed: ChangedLine[], region: LineRegion): ChangedLine[] {
  const isNear = (line: ChangedLine) => line.at >= region.start - NEAR_LINES && line.at <= region.end + NEAR_LINES
  return runsOf(changed)
    .filter(run => run.some(isNear))
    .flat()
}

/** Splits changed lines into runs of adjacent ones. A removed line shares `at` with the line after it. */
function runsOf(changed: ChangedLine[]): ChangedLine[][] {
  const runs: ChangedLine[][] = []

  for (const line of changed) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (run && last && line.at - last.at <= 1) run.push(line)
    else runs.push([line])
  }

  return runs
}

/**
 * All removed lines, then all added ones. A side with no lines starts at the thread's lines.
 * Runs with gaps between them still make one block, numbered on from its first line.
 */
function unifiedHunk(removed: HunkLine[], added: HunkLine[], olderStart: number, newerStart: number): string {
  const byLine = (a: HunkLine, b: HunkLine) => a.at - b.at
  removed.sort(byLine)
  added.sort(byLine)

  const olderFirst = removed[0]?.at ?? olderStart
  const newerFirst = added[0]?.at ?? newerStart
  const header = `@@ -${olderFirst},${removed.length} +${newerFirst},${added.length} @@`

  return [header, ...removed.map(l => `-${l.text}`), ...added.map(l => `+${l.text}`)].join('\n')
}
