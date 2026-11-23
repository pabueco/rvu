import type { PrState } from '@core/domain/prStatus'

/** How each PR state looks, as a badge's `color` or as a class for a bare icon. */
export const PR_STATE_BADGES = {
  draft: { icon: 'i-lucide-git-pull-request-draft', color: 'neutral', text: 'text-dimmed' },
  open: { icon: 'i-lucide-git-pull-request', color: 'success', text: 'text-success' },
  merged: { icon: 'i-lucide-git-merge', color: 'secondary', text: 'text-secondary' },
  closed: { icon: 'i-lucide-git-pull-request-closed', color: 'error', text: 'text-error' },
} as const satisfies Record<PrState, { icon: string; color: string; text: string }>
