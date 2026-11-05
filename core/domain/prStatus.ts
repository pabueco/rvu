import type { CheckFailure, CheckItem, CheckKind, CheckSummary, PullRequest, PullSnapshot } from './types'

export type PrState = 'draft' | 'open' | 'merged' | 'closed'

export const PR_STATE_LABELS: Record<PrState, string> = {
  draft: 'Draft',
  open: 'Open',
  merged: 'Merged',
  closed: 'Closed',
}

export function prState(pr: Pick<PullRequest, 'status' | 'merged' | 'isDraft'>): PrState {
  if (pr.status !== 'open') return pr.merged ? 'merged' : 'closed'
  return pr.isDraft ? 'draft' : 'open'
}

/** A merged PR stays merged, so it isn't one of these. */
export const CHANGEABLE_PR_STATES = ['draft', 'open', 'closed'] as const
export type ChangeablePrState = typeof CHANGEABLE_PR_STATES[number]

export type PrStateChange = 'close' | 'reopen' | 'ready' | 'draft'

/** A closed PR keeps its draft flag, and reopening doesn't change it. */
export function prStateChanges(pr: Pick<PullRequest, 'status' | 'isDraft'>, target: ChangeablePrState): PrStateChange[] {
  if (target === 'closed') return pr.status === 'closed' ? [] : ['close']
  const changes: PrStateChange[] = pr.status === 'closed' ? ['reopen'] : []
  if (target === 'open' && pr.isDraft) changes.push('ready')
  if (target === 'draft' && !pr.isDraft) changes.push('draft')
  return changes
}

export type ReviewStatus = 'approved' | 'changes_requested' | 'review_required' | 'review_requested'

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  approved: 'Approved',
  changes_requested: 'Changes requested',
  review_required: 'Review required',
  review_requested: 'Review requested',
}

/**
 * The host's decision if it has one. It only does for repos that require reviews,
 * so otherwise this reads each reviewer's latest verdict. A plain comment isn't a
 * verdict, so it doesn't overturn one.
 */
export function reviewStatus({ pr, events }: Pick<PullSnapshot, 'pr' | 'events'>): ReviewStatus | null {
  if (pr.signals?.reviewDecision) return pr.signals.reviewDecision

  const latest = new Map<string, { at: string, state: string }>()
  for (const event of events) {
    const login = event.actor?.login
    const state = event.reviewState
    if (event.kind !== 'review' || !login || !state || state === 'COMMENTED') continue
    const prior = latest.get(login)
    if (!prior || event.at >= prior.at) latest.set(login, { at: event.at, state })
  }
  const verdicts = [...latest.values()].map(v => v.state)
  if (verdicts.includes('CHANGES_REQUESTED')) return 'changes_requested'
  if (verdicts.includes('APPROVED')) return 'approved'
  return pr.reviewRequests.length ? 'review_requested' : null
}

/**
 * For a list, where a PR may not be loaded. Without its reviews, an approved PR with
 * reviewers still requested would read as "review requested", so this says nothing.
 */
export function sidebarReview(snapshot: Pick<PullSnapshot, 'pr' | 'events' | 'detailUpdatedAt'>): ReviewStatus | null {
  return snapshot.detailUpdatedAt === null && !snapshot.pr.signals ? null : reviewStatus(snapshot)
}

export interface ThreadProgress {
  resolved: number
  total: number
}

/** Only code threads can be resolved. A PR not loaded yet doesn't have any, so has no count. */
export function threadProgress({ threads }: Pick<PullSnapshot, 'threads'>): ThreadProgress | null {
  const code = threads.filter(t => t.kind === 'code')
  return code.length ? { resolved: code.filter(t => t.isResolved).length, total: code.length } : null
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

export function checksLabel(checks: CheckSummary): string {
  switch (checks.state) {
    // Every check can have been skipped, which leaves nothing to count.
    case 'success': return checks.passed ? `${plural(checks.passed, 'check')} passed` : 'Checks passed'
    case 'failure': return `${checks.failed} failing`
    case 'cancelled': return `${checks.cancelled} cancelled`
    case 'pending': return `${checks.pending} running`
  }
}

export const CHECK_FAILURE_LABELS: Record<CheckFailure, string> = {
  timed_out: 'Timed out',
  startup_failure: 'Startup failure',
  action_required: 'Action required',
  error: 'Error',
}

/** Most in need of a look first, the same order the badge picks its state in. */
const CHECK_SECTIONS: { kind: CheckKind, label: string }[] = [
  { kind: 'failed', label: 'Failing' },
  { kind: 'cancelled', label: 'Cancelled' },
  { kind: 'running', label: 'Running' },
  { kind: 'passed', label: 'Passed' },
  { kind: 'skipped', label: 'Skipped' },
]

export interface CheckSection {
  kind: CheckKind
  label: string
  checks: CheckItem[]
}

/** Only the kinds there are any of. */
export function checkSections({ items = [] }: Pick<CheckSummary, 'items'>): CheckSection[] {
  return CHECK_SECTIONS
    .map(section => ({ ...section, checks: items.filter(item => item.kind === section.kind) }))
    .filter(section => section.checks.length)
}

/** Everything the label leaves out, such as "40 passed, 40 cancelled, 7 skipped". */
export function checksBreakdown({ total, passed, failed, cancelled, pending }: CheckSummary): string {
  const skipped = total - passed - failed - cancelled - pending
  return [
    failed && `${failed} failing`,
    pending && `${pending} running`,
    passed && `${passed} passed`,
    cancelled && `${cancelled} cancelled`,
    skipped > 0 && `${skipped} skipped`,
  ].filter(Boolean).join(', ')
}
