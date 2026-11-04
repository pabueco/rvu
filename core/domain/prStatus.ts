import type { CheckSummary, PullRequest, PullSnapshot } from './types'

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
