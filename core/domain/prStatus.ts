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

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

export function checksLabel(checks: CheckSummary): string {
  if (checks.state === 'success') return plural(checks.total, 'check') + ' passed'
  if (checks.state === 'failure') return checks.failed ? `${checks.failed} failing` : 'Checks failing'
  return checks.pending ? `${checks.pending} running` : 'Checks running'
}
