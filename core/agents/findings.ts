// A review finding's lifecycle: where it sits, what the developer decided, and what later reviews found.
import { carryLines, type Compared, type LineRegion } from '../domain/changeUnderThread'
import { placeOf, sideLines } from '../domain/codeLocation'
import type { FileChange } from '../domain/prFiles'
import type { ThreadView } from '../domain/threadView'
import type { CommentPlace } from '../domain/types'
import { plural } from '../domain/words'
import type { Region } from './regions'
import { isOpenBotThread, type FindingInput, type Severity, type UpdateInput } from './reviewTools'

export const DISMISS_REASONS = ['wrong', 'doesnt-matter', 'out-of-scope'] as const
export type DismissReason = (typeof DISMISS_REASONS)[number]

export type Handoff =
  | { kind: 'comment'; draftKey: string; path: string; place: CommentPlace }
  | { kind: 'reply'; threadKey: string }
  | { kind: 'terminal'; herdr: boolean }
  | { kind: 'copy' }

export type Decision =
  | { kind: 'agreed'; at: string; handoff: Handoff | null }
  | { kind: 'dismissed'; at: string; reason: DismissReason | null; note: string }

/** A review's point of view: which review, of which type, and the commits its regions are read at. */
export interface ReviewPoint {
  reviewId: string
  typeName: string
  base: string
  head: string
  own: boolean
  at: string
}

export type StatusEvent = 'still-there' | 'addressed' | 'gone' | 'seen-again' | 'worse'

export interface StatusEntry extends ReviewPoint {
  event: StatusEvent
  note: string | null
  regions: Region[]
}

export interface Finding {
  prKey: string
  key: string // 'f1'
  order: number
  kind: string
  severity: Severity
  title: string
  before: string
  now: string
  regions: Region[]
  howToCheck: string
  unconfirmed: string
  threadKey: string | null
  found: ReviewPoint
  decision: Decision | null
  history: StatusEntry[]
}

export type FindingSection = 'to-check' | 'agreed' | 'addressed' | 'dismissed'

export const SECTIONS: readonly FindingSection[] = ['to-check', 'agreed', 'addressed', 'dismissed']

const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 }

/** The events that say what became of the code, as opposed to "seen again", which only says it was reported. */
const OUTCOME_EVENTS: readonly StatusEvent[] = ['still-there', 'addressed', 'gone', 'worse']

const STATUS_EVENTS: Record<UpdateInput['status'], StatusEvent> = {
  addressed: 'addressed',
  still_there: 'still-there',
  gone: 'gone',
  worse: 'worse',
}

export function nextKey(findings: readonly Finding[]): { key: string; order: number } {
  const order = Math.max(0, ...findings.map(finding => finding.order)) + 1
  return { key: `f${order}`, order }
}

export function newFinding(
  input: Omit<FindingInput, 'regions' | 'thread' | 'sameAs'> & { regions: Region[] },
  at: { prKey: string; key: string; order: number },
  found: ReviewPoint,
  threadKey: string | null,
): Finding {
  return {
    ...at,
    kind: input.kind,
    severity: input.severity,
    title: input.title,
    before: input.before,
    now: input.now,
    regions: input.regions,
    howToCheck: input.howToCheck,
    unconfirmed: input.unconfirmed,
    threadKey,
    found,
    decision: null,
    history: [],
  }
}

/** The newest status entry, which says what the last review that looked at it saw. */
export function lastStatus(finding: Finding): StatusEntry | null {
  return finding.history.at(-1) ?? null
}

/** 'nothing to check', '1 finding to check', '3 findings to check'. */
export const toCheckText = (count: number): string =>
  count === 0 ? 'nothing to check' : `${plural(count, 'finding')} to check`

export function sectionOf(finding: Finding): FindingSection {
  if (finding.decision?.kind === 'dismissed') return 'dismissed'

  const outcome = finding.history.findLast(entry => OUTCOME_EVENTS.includes(entry.event))
  if (outcome?.event === 'addressed' || outcome?.event === 'gone') return 'addressed'

  return finding.decision?.kind === 'agreed' ? 'agreed' : 'to-check'
}

/** Highest severity first, then in the order reported. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.order - b.order)
}

export function agree(finding: Finding, at: string, handoff: Handoff | null): Finding {
  return { ...finding, decision: { kind: 'agreed', at, handoff } }
}

export function dismiss(finding: Finding, at: string): Finding {
  return { ...finding, decision: { kind: 'dismissed', at, reason: null, note: '' } }
}

export function withReason(finding: Finding, reason: DismissReason | null, note: string): Finding {
  if (finding.decision?.kind !== 'dismissed') return finding

  return { ...finding, decision: { ...finding.decision, reason, note } }
}

/** A comment the agreement handed off to stays: the draft isn't the finding's to remove. */
export function undoDecision(finding: Finding): Finding {
  return { ...finding, decision: null }
}

export function applyUpdate(
  finding: Finding,
  update: Pick<UpdateInput, 'status' | 'note'> & { regions: Region[] },
  point: ReviewPoint,
): Finding {
  const entry: StatusEntry = {
    ...point,
    event: STATUS_EVENTS[update.status],
    note: update.note,
    regions: update.regions,
  }
  // Worse is for a dismissed finding the code made worse: it needs the developer's eyes again.
  const reopened = update.status === 'worse' && finding.decision?.kind === 'dismissed'

  return {
    ...finding,
    decision: reopened ? null : finding.decision,
    history: [...finding.history, entry],
  }
}

/** Reported again: "seen again" on a dismissed one, "still there" on another, once per review. */
export function reportedAgain(finding: Finding, point: ReviewPoint): Finding {
  if (finding.history.some(entry => entry.reviewId === point.reviewId)) return finding

  const event = finding.decision?.kind === 'dismissed' ? 'seen-again' : 'still-there'
  return { ...finding, history: [...finding.history, { ...point, event, note: null, regions: [] }] }
}

export interface Candidate {
  finding: Finding
  /** The finding's first region, carried to the head the report is read at. */
  firstNow: LineRegion | null
}

/**
 * The findings a report at `head` can repeat: all but the addressed ones. A finding found at that head has
 * its own first region; an earlier one has it as `carried` to the head, by key, or no lines.
 */
export function candidatesAt(
  findings: readonly Finding[],
  head: string,
  carried: ReadonlyMap<string, readonly (LineRegion | null)[]>,
): Candidate[] {
  return findings
    .filter(finding => sectionOf(finding) !== 'addressed')
    .map(finding => ({ finding, firstNow: firstRegionAt(finding, head, carried) }))
}

function firstRegionAt(
  finding: Finding,
  head: string,
  carried: ReadonlyMap<string, readonly (LineRegion | null)[]>,
): LineRegion | null {
  const first = finding.regions[0]
  if (finding.found.head !== head) return carried.get(finding.key)?.[0] ?? null

  return first ? { start: first.start, end: first.end } : null
}

const overlap = (a: LineRegion, b: LineRegion) => a.start <= b.end && b.start <= a.end

/** The earlier finding a report repeats: the one it names, else one of its kind on the same lines. */
export function matchEarlier(
  report: { kind: string; sameAs: string | null; first: Region },
  candidates: readonly Candidate[],
): Finding | null {
  if (report.sameAs !== null) {
    const named = candidates.find(candidate => candidate.finding.key === report.sameAs)
    if (named) return named.finding
  }

  const kind = report.kind.toLowerCase()
  const match = candidates.find(({ finding, firstNow }) => {
    const { path, at } = finding.regions[0] ?? {}
    return (
      firstNow !== null &&
      finding.kind.toLowerCase() === kind &&
      path === report.first.path &&
      at === report.first.at &&
      overlap(firstNow, report.first)
    )
  })

  return match?.finding ?? null
}

/** The thread the agent named, if it's on the PR, else an open bot thread on the first region's lines. */
export function linkedThread(named: string | null, first: Region, views: readonly ThreadView[]): string | null {
  if (named !== null && views.some(view => view.thread.key === named)) return named

  const side = first.at === 'head' ? 'new' : 'old'
  const onRegion = views.find(view => {
    const lines = sideLines(placeOf(view.thread))
    return isOpenBotThread(view) && view.thread.path === first.path && lines?.side === side && overlap(lines, first)
  })

  return onRegion?.thread.key ?? null
}

/**
 * Each region carried to the newer head; a base region stays where it is. `between` is the plain diff
 * from the older head to the newer, given only when the merge base moved: it carries regions in files
 * the PR changes at neither head.
 */
export function carryRegions(
  regions: readonly Region[],
  older: Compared,
  newer: Compared,
  between: readonly FileChange[] | null,
): (LineRegion | null)[] {
  return regions.map(region => {
    const lines = { start: region.start, end: region.end }
    if (region.at === 'base') return lines

    const ownToPR = hasFile(older, region.path) || hasFile(newer, region.path)
    if (ownToPR || between === null) return carryLines(region.path, lines, older, newer)

    return carryBetween(region.path, lines, older, newer, between)
  })
}

const isFile = (path: string) => (file: FileChange) => file.path === path || file.previousPath === path

const hasFile = (compared: Compared, path: string) => compared.files.some(isFile(path))

/** The older head stands in for a base: the lines move by what the plain diff changed above them. */
const carryBetween = (
  path: string,
  lines: LineRegion,
  older: Compared,
  newer: Compared,
  between: readonly FileChange[],
) => carryLines(path, lines, { ...older, files: [] }, { ...newer, files: [...between] })
