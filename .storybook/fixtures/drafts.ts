import { draft } from '@core/testing/builders'
import { newCommentDraft, type Draft } from '@core/drafts/drafts'
import { withSentDraft } from '@core/drafts/standIns'
import type { PullSnapshot } from '@core/domain/types'
import { viewer } from './people'
import { prs, snapshotOf, threads } from './prs'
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

const sentOf = (sending: Draft) => ({
  draft: sending,
  how: 'comment' as const,
  viewer,
  at: minutesAgo(0),
  bodyHtml: `<p>${sending.body}</p>`,
})

/** A reply on its way out, as the app holds it: its draft, and the thread with the reply already in it. */
export const sendingDraft: Draft = draft(threads.rateCode.key, prs.rateLimit.key, {
  body: 'Good catch, fixed in the next push.',
  status: 'sending',
  sendingAt: minutesAgo(0),
  createdAt: minutesAgo(1),
  updatedAt: minutesAgo(0),
})

export const sendingReply: PullSnapshot = withSentDraft(snapshotOf.rateLimit, sentOf(sendingDraft))

/** An approval of the rate-limit PR on its way out, shown at once as its own review. */
export const sendingReviewDraft: Draft = {
  ...approvingDraft,
  body: 'Looks good, thanks for the tests.',
  status: 'sending',
  sendingAt: minutesAgo(0),
  updatedAt: minutesAgo(0),
}

export const sendingReview: PullSnapshot = withSentDraft(snapshotOf.rateLimit, sentOf(sendingReviewDraft))

/** A comment on a line, on its way out. */
export const sendingCommentDraft: Draft = {
  ...newCommentDraft(
    prs.rateLimit.key,
    'sending',
    {
      path: 'server/export.ts',
      place: { subject: 'lines', side: 'new', startSide: 'new', start: 13, end: 13 },
      commit: prs.rateLimit.headOid,
    },
    minutesAgo(1),
  ),
  body: 'Should this count failed requests too?',
  status: 'sending',
  sendingAt: minutesAgo(0),
}

/** A comment on the rate limit check, being written, which the viewer could ask the agent instead. */
export const writingCommentDraft: Draft = {
  ...newCommentDraft(
    prs.rateLimit.key,
    'writing',
    {
      path: 'server/export.ts',
      place: { subject: 'lines', side: 'new', startSide: 'new', start: 9, end: 12 },
      commit: prs.rateLimit.headOid,
    },
    minutesAgo(1),
  ),
  body: 'Why is the limit per token and not per account?',
}

export const sendingComment: PullSnapshot = withSentDraft(snapshotOf.rateLimit, sentOf(sendingCommentDraft))
