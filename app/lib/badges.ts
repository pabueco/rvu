import type { BadgeProps } from '@nuxt/ui'
import type { RunStatus } from '@core/actions/runState'
import type { TurnStatus } from '@core/agents/conversation'
import type { ItemAnswer, ResponseKind } from '@core/agents/reports'
import type { CommentStatus } from '@core/documents/comments'
import type { PrState, ReviewStatus } from '@core/domain/prStatus'
import type { ReviewerState } from '@core/domain/reviewers'
import type { CheckKind, CheckSummary, ReviewVerdict, ThreadRecord } from '@core/domain/types'
import type { DraftStatus } from '@core/drafts/drafts'
import type { StageRow } from '@core/views/syncProgress'
import type { ActivityCategory, ActivityLine } from '@core/views/activityLines'

export type BadgeColor = NonNullable<BadgeProps['color']>

/** How something looks: `color` for a Nuxt UI component, `text` for a bare icon's class. */
export interface Badge {
  icon: string
  color: BadgeColor
  text: string
}

export const PR_STATE_BADGES = {
  draft: { icon: 'i-lucide-git-pull-request-draft', color: 'neutral', text: 'text-dimmed' },
  open: { icon: 'i-lucide-git-pull-request', color: 'success', text: 'text-success' },
  merged: { icon: 'i-lucide-git-merge', color: 'secondary', text: 'text-secondary' },
  closed: { icon: 'i-lucide-git-pull-request-closed', color: 'error', text: 'text-error' },
} as const satisfies Record<PrState, Badge>

/** The kinds of activity the Activity page's What filter picks. */
export const ACTIVITY_CATEGORIES = {
  comments: { icon: 'i-lucide-messages-square', label: 'Comments' },
  reviews: { icon: 'i-lucide-circle-check', label: 'Reviews' },
  requests: { icon: 'i-lucide-eye', label: 'Review requests' },
  pushes: { icon: 'i-lucide-git-commit-horizontal', label: 'Pushes' },
  lifecycle: { icon: 'i-lucide-git-pull-request', label: 'Opened, merged, closed' },
} as const satisfies Record<ActivityCategory, { icon: string; label: string }>

/** An activity line's action, where it isn't the line's own muted color: a merge and a close, as their PRs show. */
export const ACTIVITY_ACTION_TEXT: Partial<Record<ActivityLine['kind'], string>> = {
  merged: PR_STATE_BADGES.merged.text,
  closed: PR_STATE_BADGES.closed.text,
}

/** What came of a review comment's thread, as the headers of comments say it. */
export const THREAD_OUTCOME_BADGES = {
  resolved: { icon: 'i-lucide-check', label: 'Resolved' },
  outdated: { icon: 'i-lucide-history', label: 'Outdated' },
} as const satisfies Record<string, { icon: string; label: string }>

/** What came of a comment's thread, or null while it's open and current. Resolved wins, as it says more. */
export function threadOutcomeBadge(
  thread: Pick<ThreadRecord, 'isResolved' | 'isOutdated'>,
): { icon: string; label: string } | null {
  if (thread.isResolved) return THREAD_OUTCOME_BADGES.resolved
  if (thread.isOutdated) return THREAD_OUTCOME_BADGES.outdated
  return null
}

/** The verdicts every place that shows a review says the same way. */
export const REVIEW_BADGES = {
  approved: { icon: 'i-lucide-circle-check', color: 'success', text: 'text-success' },
  changes_requested: { icon: 'i-lucide-file-diff', color: 'caution', text: 'text-caution' },
  commented: { icon: 'i-lucide-message-square', color: 'neutral', text: 'text-muted' },
} as const satisfies Record<string, Badge>

/** Each reviewer's row, in the list of who reviews and in the reviewer picker. */
export const REVIEWER_ROW_BADGES: Record<ReviewerState, Pick<Badge, 'icon' | 'text'>> = {
  changes_requested: REVIEW_BADGES.changes_requested,
  requested: { icon: 'i-lucide-circle-dashed', text: 'text-dimmed' },
  approved: { icon: 'i-lucide-check', text: REVIEW_BADGES.approved.text },
  commented: REVIEW_BADGES.commented,
  dismissed: { icon: 'i-lucide-circle-slash', text: 'text-dimmed' },
}

/** Where a PR's reviews stand as a whole. */
const REVIEW_STATUS_BADGES: Record<ReviewStatus, Badge> = {
  approved: REVIEW_BADGES.approved,
  changes_requested: REVIEW_BADGES.changes_requested,
  review_required: { icon: 'i-lucide-eye', color: 'warning', text: 'text-warning' },
  review_requested: { icon: 'i-lucide-eye', color: 'neutral', text: 'text-muted' },
}

/** Without a status, the only reviews there are comments. */
export const reviewStatusBadge = (status: ReviewStatus | null): Badge =>
  status ? REVIEW_STATUS_BADGES[status] : REVIEW_BADGES.commented

export type ReviewStateBadge = Badge & { label: string }

/** A submitted review, by the state GitHub gives it. */
const REVIEW_STATE_BADGES: Record<string, ReviewStateBadge> = {
  APPROVED: { label: 'Approved', ...REVIEW_BADGES.approved },
  CHANGES_REQUESTED: { label: 'Changes requested', ...REVIEW_BADGES.changes_requested },
  COMMENTED: { label: 'Commented', ...REVIEW_BADGES.commented },
  DISMISSED: { label: 'Dismissed', icon: 'i-lucide-circle-slash', color: 'neutral', text: 'text-muted' },
}

const REVIEWED: ReviewStateBadge = { label: 'Reviewed', ...REVIEW_BADGES.commented }

/** How a review with GitHub's `state` shows. A state GitHub adds later reads as a plain review. */
export const reviewStateBadge = (state: string | undefined): ReviewStateBadge =>
  REVIEW_STATE_BADGES[state ?? ''] ?? REVIEWED

/** The verdicts a review is written with, in the order they're offered. `send` is what sending it says. */
export const REVIEW_VERDICTS = [
  { value: 'comment', label: 'Comment', send: 'Submit review', ...REVIEW_BADGES.commented },
  // The tick, as the menu and the Review button show it, is smaller than the verdict's circle.
  { value: 'approve', label: 'Approve', send: 'Approve', ...REVIEW_BADGES.approved, icon: 'i-lucide-check' },
  { value: 'request_changes', label: 'Request changes', send: 'Request changes', ...REVIEW_BADGES.changes_requested },
] as const satisfies readonly (Badge & { value: ReviewVerdict; label: string; send: string })[]

/** A thread whose code changed under it, as StateBadge colors it. */
export const ADDRESSED_BADGE = {
  icon: 'i-lucide-history',
  color: 'warning',
  text: 'text-warning',
} as const satisfies Badge

/** Where a comment on a document stands. */
export const DOCUMENT_COMMENT_BADGES = {
  unsent: { color: 'draft', text: 'text-draft' },
  sent: { color: 'neutral', text: 'text-muted' },
  resolved: { color: 'neutral', text: 'text-dimmed' },
} as const satisfies Record<CommentStatus['kind'], Omit<Badge, 'icon'>>

/** What became of the words of an open comment on a document, instead of the round it was sent in. */
export const COMMENT_WORDS_BADGES = {
  changed: { icon: ADDRESSED_BADGE.icon, color: ADDRESSED_BADGE.color, variant: 'soft', label: 'Text changed' },
  gone: {
    icon: THREAD_OUTCOME_BADGES.outdated.icon,
    color: 'neutral',
    variant: 'outline',
    label: THREAD_OUTCOME_BADGES.outdated.label,
  },
} as const

export const CHECK_BADGES = {
  failed: { icon: 'i-lucide-circle-x', color: 'error', text: 'text-error' },
  cancelled: { icon: 'i-lucide-circle-slash', color: 'neutral', text: 'text-muted' },
  running: { icon: 'i-lucide-circle-dashed', color: 'warning', text: 'text-warning' },
  waiting: { icon: 'i-lucide-circle-pause', color: 'warning', text: 'text-warning' },
  passed: { icon: 'i-lucide-circle-check', color: 'success', text: 'text-success' },
  skipped: { icon: 'i-lucide-circle-minus', color: 'neutral', text: 'text-dimmed' },
} as const satisfies Record<CheckKind, Badge>

const CHECK_KINDS: Record<CheckSummary['state'], CheckKind> = {
  success: 'passed',
  failure: 'failed',
  cancelled: 'cancelled',
  pending: 'running',
  waiting: 'waiting',
}

/** A PR's checks as a whole. */
export const checksBadge = (state: CheckSummary['state']): Badge => CHECK_BADGES[CHECK_KINDS[state]]

export const CONFLICTS_BADGE = {
  icon: 'i-lucide-git-merge-conflict',
  color: 'error',
  text: 'text-error',
  label: 'Conflicts',
} as const satisfies Badge & { label: string }

export const DRAFT_BADGES = {
  held: { icon: 'i-lucide-pencil', color: 'draft', text: 'text-draft' },
  queued: { icon: 'i-lucide-clock', color: 'draft', text: 'text-draft' },
  sending: { icon: 'i-lucide-pencil', color: 'draft', text: 'text-draft' },
  failed: { icon: 'i-lucide-triangle-alert', color: 'error', text: 'text-error' },
} as const satisfies Record<DraftStatus, Badge>

/** How far a step of setup has got, such as a stage of the first sync or a repo's checkout. */
export const STEP_BADGES = {
  done: { icon: 'i-lucide-circle-check', color: 'success', text: 'text-success' },
  now: { icon: 'i-lucide-loader-circle', color: 'primary', text: 'text-primary animate-spin' },
  later: { icon: 'i-lucide-circle-dashed', color: 'neutral', text: 'text-dimmed' },
} as const satisfies Record<StageRow['status'], Badge>

/** The starting point picker's: the pick itself, the rows that start with an icon, and the restacks it folds. */
export const STARTING_POINT_BADGES = {
  point: { icon: 'i-lucide-history', color: 'neutral', text: 'text-muted' },
  all: { icon: 'i-lucide-git-pull-request-arrow', color: 'neutral', text: 'text-dimmed' },
  looked: { icon: 'i-lucide-eye', color: 'neutral', text: 'text-dimmed' },
  restacked: { icon: 'i-lucide-git-branch', color: 'neutral', text: 'text-dimmed' },
} as const satisfies Record<string, Badge>

/** The one icon for an agent, wherever the app shows one. */
export const AGENT_ICON = 'i-lucide-bot'

/** Continuing an agent's session in a terminal. */
export const CONTINUE_ICON = 'i-lucide-message-square-reply'

/** Showing a session that's open in a terminal. */
export const SHOW_SESSION_ICON = 'i-lucide-square-terminal'

/** Where a run stands. Primary while it works or needs the user. */
export const RUN_STATUS_BADGES = {
  running: { icon: 'i-lucide-loader-circle', color: 'primary', text: 'text-primary animate-spin' },
  needs_you: { icon: 'i-lucide-message-circle-question', color: 'primary', text: 'text-primary' },
  idle: { icon: 'i-lucide-circle', color: 'neutral', text: 'text-dimmed' },
  succeeded: { icon: 'i-lucide-circle-check', color: 'success', text: 'text-success' },
  failed: { icon: 'i-lucide-circle-x', color: 'error', text: 'text-error' },
  cancelled: { icon: 'i-lucide-circle-slash', color: 'neutral', text: 'text-dimmed' },
  interrupted: { icon: 'i-lucide-circle-alert', color: 'warning', text: 'text-warning' },
} as const satisfies Record<RunStatus, Badge>

/** A message to the agent being answered, or ended without its answer. As a run's, which these are. */
export const TURN_BADGES = {
  running: { icon: 'i-lucide-loader-circle', color: 'neutral', text: 'text-muted animate-spin' },
  failed: { icon: 'i-lucide-circle-x', color: 'error', text: 'text-error' },
  stopped: { icon: 'i-lucide-circle-slash', color: 'neutral', text: 'text-muted' },
  interrupted: { icon: 'i-lucide-circle-alert', color: 'warning', text: 'text-warning' },
} as const satisfies Partial<Record<TurnStatus, Badge>>

/** What an agent said about an item. A disagreement is caution (orange) as a blocker is. */
export const RESPONSE_BADGES = {
  agree: { icon: 'i-lucide-check', color: 'neutral', text: 'text-muted' },
  disagree: { icon: 'i-lucide-circle-alert', color: 'caution', text: 'text-caution' },
  done: { icon: 'i-lucide-check-check', color: 'neutral', text: 'text-muted' },
} as const satisfies Record<ResponseKind, Badge>

/** The user's answer to an item of a report, or an agent's word that it's done. */
export const ITEM_ANSWER_BADGES = {
  agree: { icon: 'i-lucide-check', color: 'neutral', text: 'text-muted' },
  done: { icon: 'i-lucide-check-check', color: 'neutral', text: 'text-muted' },
  dismiss: { icon: 'i-lucide-x', color: 'neutral', text: 'text-muted' },
} as const satisfies Record<ItemAnswer['kind'], Badge>
