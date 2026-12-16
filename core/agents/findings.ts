// A review finding's lifecycle: where it sits, what the developer decided, and whether a later review saw it fixed.
import type { ThreadView } from '../domain/threadView'
import { plural } from '../domain/words'
import type { Region } from './regions'
import type { FindingInput, Severity } from './reviewTools'

export const DISMISS_REASONS = ['wrong', 'doesnt-matter', 'out-of-scope'] as const
export type DismissReason = (typeof DISMISS_REASONS)[number]

/** The draft an agreement started: a comment on the first region, or a reply in the thread it repeats. */
export type FindingDraft = { kind: 'comment'; draftKey: string } | { kind: 'reply'; threadKey: string }

export type Decision =
  | { kind: 'agreed'; at: string; draft: FindingDraft | null }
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

/** A later review's word that the finding is fixed, or that the code it was about is gone. */
export interface Addressed {
  by: ReviewPoint
  note: string
  /** The code that fixes it, read at `by.head`; none when the code is gone. */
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
  addressed: Addressed | null
}

export type FindingSection = 'to-check' | 'agreed' | 'addressed' | 'dismissed'

export const SECTIONS: readonly FindingSection[] = ['to-check', 'agreed', 'addressed', 'dismissed']

const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 }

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
    addressed: null,
  }
}

/** 'nothing to check', '1 finding to check', '3 findings to check'. */
export const toCheckText = (count: number): string =>
  count === 0 ? 'nothing to check' : `${plural(count, 'finding')} to check`

export function sectionOf(finding: Finding): FindingSection {
  if (finding.decision?.kind === 'dismissed') return 'dismissed'
  if (finding.addressed) return 'addressed'

  return finding.decision?.kind === 'agreed' ? 'agreed' : 'to-check'
}

/** Highest severity first, then in the order reported. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.order - b.order)
}

export function agree(finding: Finding, at: string, draft: FindingDraft | null): Finding {
  return { ...finding, decision: { kind: 'agreed', at, draft } }
}

export function dismiss(finding: Finding, at: string): Finding {
  return { ...finding, decision: { kind: 'dismissed', at, reason: null, note: '' } }
}

export function withReason(finding: Finding, reason: DismissReason | null, note: string): Finding {
  if (finding.decision?.kind !== 'dismissed') return finding

  return { ...finding, decision: { ...finding.decision, reason, note } }
}

/** A draft the agreement started stays: it isn't the finding's to remove. */
export function undoDecision(finding: Finding): Finding {
  return { ...finding, decision: null }
}

/** Addressed in a later review's eyes, whatever the developer decided. A dismissed finding never gets here. */
export function markAddressed(finding: Finding, update: { note: string; regions: Region[] }, by: ReviewPoint): Finding {
  return { ...finding, addressed: { by, ...update } }
}

/** The earlier finding a report's sameAs names, null for a new finding, or why the key is none of them. */
export function earlierNamed(
  sameAs: string | null,
  earlier: readonly Finding[],
): { ok: true; finding: Finding | null } | { ok: false; error: string } {
  if (sameAs === null) return { ok: true, finding: null }

  const named = earlier.find(finding => finding.key === sameAs)
  if (named) return { ok: true, finding: named }

  const keys = earlier.map(finding => finding.key).join(', ')
  return { ok: false, error: `sameAs ${sameAs} isn't an earlier finding in findings.json. Those are ${keys}.` }
}

/** The thread the agent named, if it's on the PR. Not one only the viewer sees: a comment on the finding would reply in it. */
export function linkedThread(named: string | null, views: readonly ThreadView[]): string | null {
  return named !== null && views.some(view => view.thread.key === named && view.state !== 'pending') ? named : null
}
