import preview from '../../../.storybook/preview'
import type { ThreadCardModel } from '@core/views/threadCard'
import { minutesAgo, hoursAgo } from '../../../.storybook/fixtures'
import ThreadCardButton from './ThreadCardButton.vue'

// A card is plain data, built from a thread's view in the app, so it's written out here.
const reply: ThreadCardModel = {
  threadKey: 'acme/web#38:t:T38a',
  prKey: 'acme/web#38',
  title: 'Move the settings page to the new layout',
  kind: 'reply',
  text: 'anna-k replied',
  compactText: 'replied',
  preview: 'Good call, done. It reads expiresAt now.',
  compactPreview: 'Good call, done. It reads expiresAt now.',
  at: minutesAgo(12),
  unread: true,
  state: 'needs_you',
  reason: 'anna-k replied to you',
  outdated: false,
  inlineComments: 0,
  reviewStats: null,
  inReview: false,
}

const meta = preview.meta({ component: ThreadCardButton, args: { card: reply, withTitle: true, now: Date.now() } })

export const Unread = meta.story({})
export const Read = meta.story({ args: { card: { ...reply, unread: false } } })
export const Selected = meta.story({ args: { selected: true } })
export const InPrList = meta.story({ args: { withTitle: false } })
export const WithState = meta.story({ args: { showState: true } })

export const ReviewRequested = meta.story({
  args: {
    card: {
      ...reply,
      kind: 'review_requested',
      text: 'anna-k asked for your review',
      compactText: 'asked for your review',
      preview: '',
      compactPreview: '',
      at: hoursAgo(4),
      reviewStats: { additions: 312, deletions: 120, changedFiles: 9 },
    },
  },
})

/** Your own PR, approved while its checks still fail. */
export const ApprovedChecksFailing = meta.story({
  args: {
    card: {
      ...reply,
      kind: 'approved',
      text: 'jonas approved · checks failing',
      compactText: 'jonas approved · checks failing',
      preview: '',
      compactPreview: '',
    },
  },
})

export const QueuedDraft = meta.story({
  args: { card: { ...reply, unread: false, state: 'waiting', draft: 'queued' } },
})
export const Outdated = meta.story({ args: { card: { ...reply, outdated: true, unread: false } } })
export const StillOpenOnGitHub = meta.story({ args: { card: { ...reply, state: 'done' }, stillOpenOn: 'GitHub' } })
