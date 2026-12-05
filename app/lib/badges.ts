import type { BadgeProps } from '@nuxt/ui'
import type { PrState } from '@core/domain/prStatus'
import type { CheckKind, ReviewVerdict } from '@core/domain/types'
import type { DraftStatus } from '@core/drafts/drafts'
import type { StepStatus } from '@core/views/catchUp'
import type { StageRow } from '@core/views/syncProgress'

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

/** The verdicts every place that shows a review says the same way. The rest stay beside their users. */
export const REVIEW_BADGES = {
  approved: { icon: 'i-lucide-circle-check', color: 'success', text: 'text-success' },
  changes_requested: { icon: 'i-lucide-file-diff', color: 'caution', text: 'text-caution' },
  commented: { icon: 'i-lucide-message-square', color: 'neutral', text: 'text-muted' },
} as const satisfies Record<string, Badge>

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

export const CHECK_BADGES = {
  failed: { icon: 'i-lucide-circle-x', color: 'error', text: 'text-error' },
  cancelled: { icon: 'i-lucide-circle-slash', color: 'neutral', text: 'text-muted' },
  running: { icon: 'i-lucide-circle-dashed', color: 'warning', text: 'text-warning' },
  waiting: { icon: 'i-lucide-circle-pause', color: 'warning', text: 'text-warning' },
  passed: { icon: 'i-lucide-circle-check', color: 'success', text: 'text-success' },
  skipped: { icon: 'i-lucide-circle-minus', color: 'neutral', text: 'text-dimmed' },
} as const satisfies Record<CheckKind, Badge>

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

/** The summary card's rows and the starting-point menu, and Catch up's steps, which follow the card's groups. */
export const SUMMARY_BADGES = {
  point: { icon: 'i-lucide-history', color: 'neutral', text: 'text-muted' },
  waiting: { icon: 'i-lucide-reply', color: 'primary', text: 'text-primary' },
  code: { icon: 'i-lucide-message-square-diff', color: ADDRESSED_BADGE.color, text: ADDRESSED_BADGE.text },
  files: { icon: 'i-lucide-file-diff', color: 'neutral', text: 'text-muted' },
  /** How big the PR is, on All changes. */
  size: { icon: 'i-lucide-files', color: 'neutral', text: 'text-muted' },
  restacked: { icon: 'i-lucide-git-branch', color: 'neutral', text: 'text-dimmed' },
} as const satisfies Record<string, Badge>

/** Catch up's steps: checked by what the viewer did, read without checking, or not looked at yet. */
export const CATCH_UP_BADGES = {
  checked: { icon: 'i-lucide-circle-check', color: 'success', text: 'text-success' },
  read: { icon: 'i-lucide-circle-dot', color: 'neutral', text: 'text-muted' },
  todo: { icon: 'i-lucide-circle', color: 'neutral', text: 'text-dimmed' },
} as const satisfies Record<StepStatus, Badge>
