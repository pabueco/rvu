import { draft } from '@core/testing/builders'
import type { Draft } from '@core/drafts/drafts'
import { prs, threads } from './prs'
import { hoursAgo, minutesAgo } from './time'

/** The viewer's unsent writing: one held, one waiting for a push, one that failed. */
export const drafts: Draft[] = [
  draft(threads.settingsCode.key, prs.settingsLayout.key, {
    body: 'Looks right now. One nit: the grid gap reads tighter than the old page.',
    createdAt: minutesAgo(8),
    updatedAt: minutesAgo(3),
  }),
  draft(threads.rateCode.key, prs.rateLimit.key, {
    body: 'Thanks, I’ll check again after the fix lands.',
    mode: 'after_push',
    status: 'queued',
    queuedAtHead: prs.rateLimit.headOid,
    createdAt: hoursAgo(2),
    updatedAt: hoursAgo(2),
  }),
  draft(threads.sessionStoreMain.key, prs.sessionStore.key, {
    body: 'Merging once the stack above is reviewed.',
    status: 'failed',
    error: 'GitHub answered 502 Bad Gateway.',
    createdAt: hoursAgo(1),
    updatedAt: minutesAgo(50),
  }),
]

/** A review of the rate-limit PR, approving it, before anything is written. */
export const approvingDraft: Draft = draft(threads.rateMain.key, prs.rateLimit.key, {
  review: 'approve',
  createdAt: minutesAgo(2),
  updatedAt: minutesAgo(2),
})
