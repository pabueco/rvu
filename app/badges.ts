import type { PrState } from '@core/domain/prStatus'
import type { CheckKind } from '@core/domain/types'
import type { DraftStatus } from '@core/drafts/drafts'

export type BadgeColor = 'neutral' | 'primary' | 'secondary' | 'success' | 'warning' | 'caution' | 'error' | 'draft'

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
