import { pendingThreadKeys } from './pendingReview'
import { openReviewRequests, reviewers, type Reviewer } from './reviewers'
import type { CheckFailure, CheckItem, CheckKind, CheckSummary, PullRequest, PullSnapshot } from './types'
import { plural } from './words'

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

/**
 * A PR seen leaving the open list and not read since. The list holds open PRs only, so
 * it may as well have been merged: only reading it again tells, and gives when.
 */
export const outcomeUnknown = (pr: Pick<PullRequest, 'status' | 'closedAt'>) => pr.status === 'closed' && !pr.closedAt

/** A merged PR stays merged, so it isn't one of these. */
export const CHANGEABLE_PR_STATES = ['draft', 'open', 'closed'] as const
export type ChangeablePrState = (typeof CHANGEABLE_PR_STATES)[number]

export type PrStateChange = 'close' | 'reopen' | 'ready' | 'draft'

/** A closed PR keeps its draft flag, and reopening doesn't change it. */
export function prStateChanges(
  pr: Pick<PullRequest, 'status' | 'isDraft'>,
  target: ChangeablePrState,
): PrStateChange[] {
  if (target === 'closed') return pr.status === 'closed' ? [] : ['close']
  const changes: PrStateChange[] = pr.status === 'closed' ? ['reopen'] : []
  if (target === 'open' && pr.isDraft) changes.push('ready')
  if (target === 'draft' && !pr.isDraft) changes.push('draft')
  return changes
}

type ReviewInput = Pick<PullSnapshot, 'pr' | 'events' | 'reviewRequestedAt' | 'reviewRequestedBy'>

export type ReviewStatus = 'approved' | 'changes_requested' | 'review_required' | 'review_requested'

const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  approved: 'Approved',
  changes_requested: 'Changes requested',
  review_required: 'Review required',
  review_requested: 'Review requested',
}

/**
 * The host's decision if it has one. It only does for repos that require reviews,
 * so otherwise this reads each reviewer's latest verdict. A bot's verdict only
 * counts if it's one of `reviewBots`.
 */
export function reviewStatus(snapshot: ReviewInput, reviewBots: string[] = []): ReviewStatus | null {
  if (snapshot.pr.signals?.reviewDecision) return snapshot.pr.signals.reviewDecision
  const { people } = reviewers(snapshot, reviewBots)
  if (people.some(r => r.state === 'changes_requested')) return 'changes_requested'
  if (people.some(r => r.state === 'approved')) return 'approved'
  return openReviewRequests(snapshot).length ? 'review_requested' : null
}

/**
 * What the review badge says. With more than one reviewer it counts approvals,
 * unless verdicts disagree, which only the list of reviewers can explain.
 */
export function reviewLabel(status: ReviewStatus | null, people: Reviewer[]): string | null {
  const reviewed = people.filter(r => r.state !== 'requested').length
  if (!status) return reviewed ? plural(reviewed, 'review') : null
  if (people.length < 2) return REVIEW_STATUS_LABELS[status]

  const approved = people.filter(r => r.state === 'approved').length
  const changes = people.some(r => r.state === 'changes_requested')
  if (approved && changes) return plural(reviewed, 'review')
  if (changes) return REVIEW_STATUS_LABELS.changes_requested
  if (approved) return `${approved}/${people.length} approved`
  return REVIEW_STATUS_LABELS[status]
}

export interface ThreadProgress {
  resolved: number
  total: number
}

/**
 * Only code threads can be resolved, and not while they're still in the viewer's pending review.
 * A PR not loaded yet doesn't have any, so has no count.
 */
export function threadProgress(s: Pick<PullSnapshot, 'threads' | 'events'>): ThreadProgress | null {
  const pending = pendingThreadKeys(s)
  const code = s.threads.filter(t => t.kind === 'code' && !pending.has(t.key))
  return code.length ? { resolved: code.filter(t => t.isResolved).length, total: code.length } : null
}

/** The code threads still open, 0 without any. */
export function unresolvedThreads(progress: ThreadProgress | null): number {
  return progress ? progress.total - progress.resolved : 0
}

export function checksLabel(checks: CheckSummary): string {
  switch (checks.state) {
    // Every check can have been skipped, which leaves nothing to count.
    case 'success':
      return checks.passed ? `${plural(checks.passed, 'check')} passed` : 'Checks passed'
    case 'failure':
      return `${checks.failed} failing`
    case 'cancelled':
      return `${checks.cancelled} cancelled`
    // Running wins over failing, as more can still fail, but what already went wrong is said too.
    case 'pending':
      return [
        `${checks.pending} running`,
        checks.failed && `${checks.failed} failing`,
        checks.cancelled && `${checks.cancelled} cancelled`,
      ]
        .filter(Boolean)
        .join(', ')
    case 'waiting':
      return `${checks.waiting ?? 0} waiting`
  }
}

export const CHECK_FAILURE_LABELS: Record<CheckFailure, string> = {
  timed_out: 'Timed out',
  startup_failure: 'Startup failure',
  action_required: 'Action required',
  error: 'Error',
}

/** Most in need of a look first. */
const CHECK_SECTIONS: { kind: CheckKind; label: string }[] = [
  { kind: 'failed', label: 'Failing' },
  { kind: 'cancelled', label: 'Cancelled' },
  { kind: 'running', label: 'Running' },
  { kind: 'waiting', label: 'Waiting' },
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
  return CHECK_SECTIONS.map(section => ({
    ...section,
    checks: items.filter(item => item.kind === section.kind),
  })).filter(section => section.checks.length)
}

const CHECK_COUNT_WORDS: Record<CheckKind, string> = {
  failed: 'failing',
  cancelled: 'cancelled',
  running: 'running',
  waiting: 'waiting',
  passed: 'passed',
  skipped: 'skipped',
}

/** How many checks had one kind of result, in words, such as "40 passed". */
export interface CheckCount {
  kind: CheckKind
  text: string
}

/** Every kind of result there is, in the sections' order, working out the skipped ones. */
export function checkCounts({ total, passed, failed, cancelled, pending, waiting = 0 }: CheckSummary): CheckCount[] {
  const skipped = total - passed - failed - cancelled - pending - waiting
  const counts: Record<CheckKind, number> = { failed, cancelled, running: pending, waiting, passed, skipped }
  return CHECK_SECTIONS.filter(({ kind }) => counts[kind] > 0).map(({ kind }) => ({
    kind,
    text: `${counts[kind]} ${CHECK_COUNT_WORDS[kind]}`,
  }))
}

/** Every count there is, one per line, such as "1 cancelled\n40 passed\n7 skipped". */
export function checksBreakdown(checks: CheckSummary): string {
  return checkCounts(checks)
    .map(count => count.text)
    .join('\n')
}

/** The open PR created last, which makes a sample that looks like what the viewer is working on. */
export function newestOpenPr(snapshots: Iterable<PullSnapshot>): PullRequest | null {
  let newest: PullRequest | null = null
  for (const { pr } of snapshots) {
    if (pr.status === 'open' && (!newest || pr.createdAt > newest.createdAt)) newest = pr
  }
  return newest
}
