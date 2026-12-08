import { snapshot } from '@core/testing/builders'
import { emptyLocalState, type LocalState } from '@core/domain/threadView'
import type { Actor, ConvEvent, PullRequest, PullSnapshot, ThreadRecord } from '@core/domain/types'
import { anna, ciBot, jonas, lee, lucy, sam } from './people'
import {
  HUNK,
  WEB,
  codeThread,
  mainThread,
  prIn,
  prs,
  review,
  said,
  snapshotOf,
  stackThreads,
  stackWithThreads,
  threads,
} from './prs'
import { minutesAgo } from './time'

// What happened on the viewer's PRs over two weeks, for the Activity page: today, yesterday,
// three days ago and thirteen days ago, the last still inside the page's two weeks. Every PR
// was opened on one of those days, so no other day has activity.
//
// Today, newest first: sam force-pushes the stack's top two PRs after anna's review of #42
// and its replies; lucy asks sam to review #112; sam asks anna to review the stack's top two
// PRs at once; anna approves #41 alone; ci-bot comments on #112's code; jonas merges #40; and
// anna writes a long reply on #38.

/** Today is day 0. */
type Day = 0 | 1 | 3 | 13

/** A time on an earlier day, this many minutes before now's time of day then. */
const onDay = (day: Day, minutes: number) => minutesAgo(day * 24 * 60 + minutes)

interface Dated {
  day: Day
  event: ConvEvent
}

const dated = (day: Day, event: ConvEvent): Dated => ({ day, event })

function forcePush(p: PullRequest, actor: Actor, at: string): ConvEvent {
  return {
    id: `${p.key}:force:${at}`,
    kind: 'force_push',
    prKey: p.key,
    at,
    actor,
    commit: `${p.headOid}b`,
    replacedCommit: p.headOid,
  }
}

function push(p: PullRequest, actor: Actor, at: string, commit: string): ConvEvent {
  return { id: `${p.key}:push:${commit}`, kind: 'push', prKey: p.key, at, actor, commit }
}

/** An inline comment filed with a review. */
const filed = (event: ConvEvent, inReview: ConvEvent): ConvEvent => ({ ...event, reviewId: inReview.id })

// The stack: #41 at the bottom, then #42, and #43, a draft, on top.

const sessionStore: PullRequest = { ...prs.sessionStore, createdAt: onDay(13, 0) }
const refreshTokens: PullRequest = { ...prs.refreshTokens, createdAt: onDay(3, 120) }
const sessionBanner: PullRequest = { ...prs.sessionBanner, createdAt: onDay(3, 60) }

const [storeBase, refreshBase, bannerBase] = stackWithThreads as [PullSnapshot, PullSnapshot, PullSnapshot]

const storeApproval = review(sessionStore, anna, onDay(0, 75), 'APPROVED', 'Nice and small. Ship it.')
const storeEvents: Dated[] = [
  dated(0, storeApproval),
  dated(
    0,
    said(
      stackThreads.sessionStoreQuestion,
      anna,
      onDay(0, 70),
      'Does the store need to be async, or is a getter enough?',
    ),
  ),
]

// Anna's review of #42: three comments, the first on a thread resolved after two replies, the
// second on code that has since changed.
const refreshNote: ThreadRecord = { ...stackThreads.refreshTokensNote, isResolved: true }
const refreshTimer: ThreadRecord = {
  ...codeThread(refreshTokens, 'T42b', 'app/session/refresh.ts', 31, HUNK),
  isOutdated: true,
}
const refreshClient = codeThread(refreshTokens, 'T42c', 'app/session/client.ts', 9, HUNK)

const refreshReview = review(
  refreshTokens,
  anna,
  onDay(0, 35),
  'CHANGES_REQUESTED',
  'Close. A few things about the timer first.',
)
const refreshEvents: Dated[] = [
  dated(0, { ...refreshReview, inlineCommentCount: 3 }),
  dated(
    0,
    filed(
      said(refreshNote, anna, onDay(0, 38), 'Should the timer stop while the window is hidden? It keeps refreshing.'),
      refreshReview,
    ),
  ),
  dated(
    0,
    filed(said(refreshTimer, anna, onDay(0, 37), 'This reads the expiry twice. Could it take it once?'), refreshReview),
  ),
  dated(
    0,
    filed(said(refreshClient, anna, onDay(0, 36), 'Nit: `retry` reads better as `refreshOnce`.'), refreshReview),
  ),
  dated(0, {
    ...said(refreshNote, sam, onDay(0, 20), 'It pauses now, and picks up again on focus.'),
    reactions: [{ content: 'HOORAY', count: 1, viewerReacted: false }],
  }),
  dated(0, said(refreshNote, anna, onDay(0, 12), 'Perfect, thanks.')),
  dated(0, forcePush(refreshTokens, sam, onDay(0, 5))),
]

const bannerEvents: Dated[] = [dated(0, forcePush(sessionBanner, sam, onDay(0, 6)))]

/** sam asking anna to review the stack's top two PRs, both at once. */
const askedAnna: Pick<PullSnapshot, 'reviewRequestedAt' | 'reviewRequestedBy'> = {
  reviewRequestedAt: { [anna.login]: onDay(0, 50) },
  reviewRequestedBy: { [anna.login]: sam.login },
}

// Anna's PR, which sam reviews. Opened thirteen days ago.
const settingsLayout: PullRequest = { ...prs.settingsLayout, createdAt: onDay(13, 400) }

const LONG_REPLY = [
  'Good catch on the expiry. I moved it into the session itself, so the page doesn’t keep its own copy any more. While I was in there I looked at the other places that read it:',
  '- the header’s countdown reads `expiresAt` directly now\n- the settings form no longer caches it on mount\n- the logout timer still has its own copy, which I’d rather fix in a follow-up, since it touches the worker',
  'The grid gap is back to the old page’s 24px. I checked it against the design file, and the spacing between the sections matches now, the narrow layout included, where the sidebar folds under the form.',
  'One open question: should the danger zone keep its red border? The new layout puts it in a card of its own, so the border may be too much. Happy either way, tell me what you prefer and I’ll push it.',
]
const LONG_REPLY_HTML = [
  `<p>${LONG_REPLY[0]!}</p>`,
  '<ul><li>the header’s countdown reads <code>expiresAt</code> directly now</li><li>the settings form no longer caches it on mount</li><li>the logout timer still has its own copy, which I’d rather fix in a follow-up, since it touches the worker</li></ul>',
  `<p>${LONG_REPLY[2]!}</p>`,
  `<p>${LONG_REPLY[3]!}</p>`,
].join('')

const settingsEvents: Dated[] = [
  dated(1, said(threads.settingsCode, sam, onDay(1, 0), 'Could this read the expiry from the session itself?')),
  dated(0, {
    ...said(threads.settingsCode, anna, onDay(0, 160), LONG_REPLY.join('\n\n')),
    bodyHtml: LONG_REPLY_HTML,
  }),
]

// jonas's PR in acme/api: a review asked for today, and a bot's note on new code.

const rateLimit: PullRequest = { ...prs.rateLimit, createdAt: onDay(3, 400) }
const limitCode = codeThread(rateLimit, 'T112b', 'server/limit.ts', 4, HUNK)

const rateEvents: Dated[] = [
  dated(
    1,
    said(threads.rateCode, sam, onDay(1, 60), 'What happens to a request over the limit, a 429 with Retry-After?'),
  ),
  dated(1, push(rateLimit, jonas, onDay(1, 40), 'r1')),
  dated(1, push(rateLimit, jonas, onDay(1, 38), 'r2')),
  dated(1, said(threads.rateCode, jonas, onDay(1, 30), 'Yes, 429 with Retry-After. Added a test for it.')),
  dated(0, said(limitCode, ciBot, onDay(0, 100), 'These 2 new branches have no tests.')),
]
const LUCYS_REQUEST = onDay(0, 45)

// Anna's fix, approved by sam and merged by jonas today.

const datePickerOpen = prIn(WEB, 40, {
  title: 'Fix the date picker in Safari',
  author: anna,
  headRef: 'anna/safari-date-picker',
  createdAt: onDay(3, 300),
  updatedAt: onDay(0, 130),
})
const datePickerMerged: PullRequest = {
  ...datePickerOpen,
  status: 'closed',
  merged: true,
  closedAt: onDay(0, 130),
  closedBy: jonas,
}
const datePickerEvents: Dated[] = [
  dated(3, review(datePickerOpen, sam, onDay(3, 200), 'APPROVED', 'Works in Safari 17 and 18.')),
]

/** The snapshots with only the events of these days. */
function activityOn(days: Day[]): PullSnapshot[] {
  const on = (events: Dated[]) => events.filter(e => days.includes(e.day)).map(e => e.event)
  const today = days.includes(0)

  return [
    { ...storeBase, pr: sessionStore, events: on(storeEvents) },
    {
      ...refreshBase,
      pr: refreshTokens,
      threads: [mainThread(refreshTokens), refreshNote, refreshTimer, refreshClient],
      events: on(refreshEvents),
      ...(today && askedAnna),
    },
    { ...bannerBase, pr: sessionBanner, events: on(bannerEvents), ...(today && askedAnna) },
    { ...snapshotOf.settingsLayout, pr: settingsLayout, events: on(settingsEvents) },
    {
      ...snapshotOf.rateLimit,
      pr: rateLimit,
      threads: [...snapshotOf.rateLimit.threads, limitCode],
      events: on(rateEvents),
      ...(today && { reviewRequestedAt: { sam: LUCYS_REQUEST }, reviewRequestedBy: { sam: lucy.login } }),
    },
    snapshot(today ? datePickerMerged : datePickerOpen, {
      threads: [mainThread(datePickerOpen)],
      events: on(datePickerEvents),
    }),
  ]
}

/** The PR that only Activity's fixture has: anna's fix, which jonas merged today. */
export const mergedToday = datePickerMerged

export const activitySnapshots = activityOn([0, 1, 3, 13])

/** As on a Monday: nothing yesterday, so the page opens on today and three days ago. */
export const mondaySnapshots = activityOn([0, 3, 13])

/** Nothing has happened yet today. */
export const quietTodaySnapshots = activityOn([1, 3, 13])

// lee's stack of six, whose bottom five he force-pushed today after a rebase: one line with a
// run of places, "#1 – #5".

const SETTINGS_STEPS = [
  'Move the settings page to its own route',
  'Split the profile form out of settings',
  'Split the notification form out of settings',
  'Share one save bar across the settings forms',
  'Validate the settings forms on blur',
  'Remember the last settings tab',
]

const settingsStack = SETTINGS_STEPS.map((title, index) =>
  prIn(WEB, 60 + index, {
    title,
    author: lee,
    headRef: `lee/settings-${index + 1}`,
    ...(index > 0 && { baseRef: `lee/settings-${index}`, baseOid: `h${59 + index}` }),
    createdAt: onDay(3, 100 - index),
  }),
)

/** A stack of six with a push to its bottom five, within a few minutes. */
export const stackPushedMostlySnapshots: PullSnapshot[] = settingsStack.map((p, index) =>
  snapshot(p, {
    threads: [mainThread(p)],
    events: index < 5 ? [forcePush(p, lee, onDay(0, 30 - index))] : [],
  }),
)

/** Every thread read until a quarter of an hour ago, so only anna's latest reply is new. */
export const activityLocal: LocalState = {
  ...emptyLocalState(),
  readThrough: Object.fromEntries(
    activitySnapshots.flatMap(s => s.threads).map(thread => [thread.key, minutesAgo(15)]),
  ),
}
