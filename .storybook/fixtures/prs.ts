import type { SavedStackName } from '@core/domain/stackNames'
import { comment, pr, snapshot } from '@core/testing/builders'
import type {
  Actor,
  CheckSummary,
  ConvEvent,
  PrSignals,
  PullRequest,
  PullSnapshot,
  ThreadRecord,
} from '@core/domain/types'
import { anna, ciBot, coderabbit, jonas, lee, linearBot, sam } from './people'
import { daysAgo, hoursAgo, minutesAgo } from './time'

export const WEB = 'acme/web'
export const API = 'acme/api'

export function prIn(repo: string, number: number, extra: Partial<PullRequest>): PullRequest {
  return pr(number, {
    key: `${repo}#${number}`,
    nodeId: `${repo}-${number}`,
    repo,
    url: `https://github.com/${repo}/pull/${number}`,
    stats: { additions: 120, deletions: 34, changedFiles: 6 },
    ...extra,
  })
}

const passing: CheckSummary = { state: 'success', total: 8, passed: 8, failed: 0, cancelled: 0, pending: 0, waiting: 0 }
const failing: CheckSummary = {
  state: 'failure',
  total: 8,
  passed: 6,
  failed: 2,
  cancelled: 0,
  pending: 0,
  waiting: 0,
  items: [
    { id: 'c1', name: 'test / unit', url: null, kind: 'failed' },
    { id: 'c2', name: 'lint', url: null, kind: 'failed' },
    { id: 'c3', name: 'build', url: null, kind: 'passed' },
  ],
}
// A job of the run a push replaced stays cancelled until the new run gets to it.
const running: CheckSummary = {
  state: 'pending',
  total: 12,
  passed: 6,
  failed: 0,
  cancelled: 1,
  pending: 3,
  waiting: 0,
}

export const checkSummaries = { passing, failing, running }

const signals = (checks: CheckSummary | null, extra: Partial<PrSignals> = {}): PrSignals => ({
  reviewDecision: 'review_required',
  mergeable: 'mergeable',
  checks,
  ...extra,
})

export function mainThread(p: PullRequest): ThreadRecord {
  return {
    key: `${p.key}:main`,
    prKey: p.key,
    kind: 'main',
    remoteId: p.nodeId,
    isResolved: false,
    isOutdated: false,
    path: null,
    lineRange: null,
    diffHunk: null,
    can: { reply: true, resolve: false, unresolve: false },
    url: p.url,
  }
}

export function codeThread(p: PullRequest, id: string, path: string, line: number, hunk: string): ThreadRecord {
  return {
    key: `${p.key}:t:${id}`,
    prKey: p.key,
    kind: 'code',
    remoteId: id,
    isResolved: false,
    isOutdated: false,
    path,
    lineRange: { start: line, end: line },
    place: { subject: 'lines', side: 'new', startSide: 'new', start: line, end: line },
    diffHunk: hunk,
    can: { reply: true, resolve: true, unresolve: false },
    url: `${p.url}#discussion_${id}`,
  }
}

const description = (p: PullRequest, body: string): ConvEvent => ({
  id: `${p.key}:description`,
  kind: 'description',
  prKey: p.key,
  threadKey: `${p.key}:main`,
  at: p.createdAt,
  actor: p.author,
  body,
  bodyHtml: `<p>${body}</p>`,
  url: p.url,
})

/** A comment on a thread, with the HTML GitHub would send along. */
export function said(thread: ThreadRecord, actor: Actor, at: string, body: string): ConvEvent {
  return { ...comment(thread.key, thread.prKey, actor, at, body), bodyHtml: `<p>${body}</p>` }
}

export const review = (p: PullRequest, actor: Actor, at: string, state: string, body = ''): ConvEvent => ({
  id: `${p.key}:review:${actor.login}:${at}`,
  kind: 'review',
  prKey: p.key,
  threadKey: `${p.key}:main`,
  at,
  actor,
  body,
  bodyHtml: body ? `<p>${body}</p>` : '',
  reviewState: state,
})

export const HUNK = `@@ -12,7 +12,9 @@ export function createSession(store: SessionStore) {
   const session = store.read()
-  if (!session) return null
+  if (!session || session.expiresAt < Date.now()) {
+    return null
+  }
   return session`

const RATE_HUNK = `@@ -5,3 +8,6 @@ export async function exportOrders(req: Request) {
   const token = req.headers.get('authorization')
+  const wait = limit.take(token)
+  if (wait > 0) {
+    return new Response('Too many exports', {`

// The viewer's stack in acme/web: three PRs, each on the one before. Their labels and
// reviewers differ, so picking them all shows both as mixed.

const AUTH = { id: 'l3', name: 'auth', color: '0e8a16' }
const NEEDS_QA = { id: 'l4', name: 'needs-qa', color: 'fbca04' }

const sessionStore = prIn(WEB, 41, {
  title: 'Extract the session store',
  author: sam,
  headRef: 'sam/session-store',
  createdAt: daysAgo(3),
  updatedAt: hoursAgo(2),
  signals: signals(passing, { reviewDecision: 'approved' }),
  reviewRequests: [{ kind: 'user', login: 'anna-k' }],
  labels: [AUTH],
})
const refreshTokens = prIn(WEB, 42, {
  title: 'Refresh tokens before they expire',
  author: sam,
  baseRef: 'sam/session-store',
  baseOid: 'h41',
  headRef: 'sam/refresh-tokens',
  createdAt: daysAgo(2),
  updatedAt: minutesAgo(40),
  signals: signals(running),
  reviewRequests: [{ kind: 'user', login: 'jonas' }],
  labels: [AUTH, NEEDS_QA],
})
const sessionBanner = prIn(WEB, 43, {
  title: 'Show a banner when the session ends',
  author: sam,
  isDraft: true,
  baseRef: 'sam/refresh-tokens',
  baseOid: 'h42',
  headRef: 'sam/session-banner',
  createdAt: hoursAgo(20),
  updatedAt: hoursAgo(5),
  signals: signals(null),
})

// Someone else's PR waiting on the viewer's review, with a thread that needs them.

const settingsLayout = prIn(WEB, 38, {
  title: 'Move the settings page to the new layout',
  author: anna,
  headRef: 'anna/settings-layout',
  createdAt: daysAgo(4),
  updatedAt: minutesAgo(12),
  signals: signals(passing),
  reviewRequests: [{ kind: 'user', login: 'sam' }],
  labels: [
    { id: 'l1', name: 'ui', color: '7057ff' },
    { id: 'l2', name: 'settings', color: 'e99695' },
  ],
})

// acme/api: failing checks, and a draft with a very long title.

const rateLimit = prIn(API, 112, {
  title: 'Rate-limit the export endpoint',
  author: jonas,
  headRef: 'jonas/export-rate-limit',
  // As in the Files sample.
  stats: { additions: 39, deletions: 1, changedFiles: 4 },
  createdAt: daysAgo(1),
  updatedAt: minutesAgo(5),
  signals: signals(failing, { reviewDecision: 'changes_requested' }),
  reviewRequests: [{ kind: 'user', login: 'sam' }],
})
const longTitle = prIn(API, 108, {
  title:
    'Replace the hand-written pagination helpers with the cursor-based client and drop the offset fallback for older integrations',
  author: lee,
  isDraft: true,
  headRef: 'lee/cursor-pagination',
  createdAt: daysAgo(6),
  updatedAt: daysAgo(1),
  signals: signals(passing, { mergeable: 'conflicting' }),
})

const sessionStoreMain = mainThread(sessionStore)
const settingsMain = mainThread(settingsLayout)
const settingsCode = codeThread(settingsLayout, 'T38a', 'app/pages/settings/session.ts', 14, HUNK)
const rateMain = mainThread(rateLimit)
const rateCode = codeThread(rateLimit, 'T112a', 'server/export.ts', 11, RATE_HUNK)

export const prs = { sessionStore, refreshTokens, sessionBanner, settingsLayout, rateLimit, longTitle }

/** The session stack's name, as naming gave it. */
export const stackNames: Record<string, SavedStackName[]> = {
  [WEB]: [{ name: 'Session refresh', prKeys: [sessionStore.key, refreshTokens.key, sessionBanner.key], by: 'llm' }],
}

export const threads = { sessionStoreMain, settingsMain, settingsCode, rateMain, rateCode }

/** Each PR's snapshot by name, for stories that show one PR. */
export const snapshotOf = {
  sessionStore: snapshot(sessionStore, {
    threads: [sessionStoreMain],
    events: [
      description(sessionStore, 'Moves session reads and writes behind one store, so the next PRs can refresh tokens.'),
      review(sessionStore, anna, hoursAgo(3), 'APPROVED', 'Nice and small. Ship it.'),
    ],
  }),
  refreshTokens: snapshot(refreshTokens, {
    threads: [mainThread(refreshTokens)],
    events: [description(refreshTokens, 'Refreshes a token a minute before it expires instead of after a 401.')],
  }),
  sessionBanner: snapshot(sessionBanner, { threads: [mainThread(sessionBanner)], events: [] }),
  settingsLayout: snapshot(settingsLayout, {
    threads: [settingsMain, settingsCode],
    events: [
      description(settingsLayout, 'Same sections, new grid. Screenshots below.'),
      said(settingsCode, sam, hoursAgo(6), 'Could this read the expiry from the session itself?'),
      said(settingsCode, anna, minutesAgo(12), 'Good call, done. It reads `expiresAt` now.'),
    ],
  }),
  rateLimit: snapshot(rateLimit, {
    threads: [rateMain, rateCode],
    events: [
      description(rateLimit, 'Caps exports at 10 a minute per token.'),
      said(rateCode, sam, hoursAgo(20), 'What happens to a request over the limit, a 429 with Retry-After?'),
      said(rateCode, jonas, minutesAgo(5), 'Yes, 429 with Retry-After. Added a test for it.'),
      said(rateMain, ciBot, minutesAgo(4), 'Coverage dropped by 0.4%.'),
    ],
  }),
  longTitle: snapshot(longTitle, {
    threads: [mainThread(longTitle)],
    events: [description(longTitle, 'Still needs the migration notes.')],
  }),
}

export const snapshots: PullSnapshot[] = Object.values(snapshotOf)

// More of the open PRs around sam, one for each of the Overview's groups.

const emailDarkMode = prIn(WEB, 51, {
  title: 'Support dark mode in the email templates',
  author: sam,
  headRef: 'sam/email-dark-mode',
  createdAt: daysAgo(2),
  updatedAt: hoursAgo(1),
  stats: { additions: 86, deletions: 12, changedFiles: 4 },
  signals: signals(passing, { reviewDecision: 'approved' }),
})

const orgSettingsCache = prIn(API, 118, {
  title: 'Cache org settings for the length of a request',
  author: sam,
  headRef: 'sam/org-settings-cache',
  createdAt: daysAgo(1),
  updatedAt: hoursAgo(5),
  stats: { additions: 54, deletions: 9, changedFiles: 3 },
  signals: signals(running),
  reviewRequests: [{ kind: 'user', login: 'lee-wong' }],
})

const billingQueue = prIn(API, 121, {
  title: 'Send billing emails from the job queue',
  author: lee,
  headRef: 'lee/billing-queue',
  createdAt: hoursAgo(20),
  updatedAt: hoursAgo(2),
  stats: { additions: 212, deletions: 87, changedFiles: 9 },
  signals: signals(passing),
  reviewRequests: [{ kind: 'user', login: 'sam' }],
})

const datePicker = prIn(WEB, 55, {
  title: 'Try the new date picker on the reports page',
  author: sam,
  isDraft: true,
  headRef: 'sam/date-picker',
  createdAt: hoursAgo(30),
  updatedAt: hoursAgo(8),
  stats: { additions: 140, deletions: 61, changedFiles: 5 },
  signals: signals(passing),
})

export const moreOpenPrs: PullSnapshot[] = [
  snapshot(emailDarkMode, {
    threads: [mainThread(emailDarkMode)],
    events: [review(emailDarkMode, lee, hoursAgo(1), 'APPROVED', 'Looks good in Outlook too.')],
  }),
  snapshot(orgSettingsCache, { threads: [mainThread(orgSettingsCache)] }),
  snapshot(billingQueue, { threads: [mainThread(billingQueue)] }),
  snapshot(datePicker, { threads: [mainThread(datePicker)] }),
]

/** The same PRs, with sam having merged the rate limit a few minutes ago, threads and all. */
export const snapshotsWithRateLimitMerged: PullSnapshot[] = snapshots.map(s =>
  s === snapshotOf.rateLimit
    ? { ...s, pr: { ...rateLimit, status: 'closed', merged: true, closedAt: minutesAgo(2), closedBy: sam } }
    : s,
)

/**
 * The session store after a round of feedback: jonas asked for changes, lee approved, anna, who
 * approved, is asked again, and CodeRabbit commented.
 */
export const sessionStoreReviewed: PullSnapshot = {
  ...snapshotOf.sessionStore,
  events: [
    ...snapshotOf.sessionStore.events,
    review(sessionStore, jonas, daysAgo(2), 'CHANGES_REQUESTED', 'The store should own the expiry too.'),
    review(sessionStore, lee, hoursAgo(5), 'APPROVED'),
    review(sessionStore, coderabbit, hoursAgo(4), 'COMMENTED', 'Two nitpicks on the store.'),
  ],
  reviewRequestedAt: { [anna.login]: hoursAgo(1) },
  reviewRequestedBy: { [anna.login]: sam.login },
}

/** The viewer's own PR with two code comments from reviewers, both waiting on them. */
const sessionStoreCommented = codeThread(sessionStore, 'T41a', 'app/session/store.ts', 14, HUNK)
const sessionStoreAsked = codeThread(sessionStore, 'T41b', 'app/session/store.ts', 31, HUNK)

export const sessionStoreWithComments: PullSnapshot = {
  ...snapshotOf.sessionStore,
  threads: [sessionStoreMain, sessionStoreCommented, sessionStoreAsked],
  events: [
    ...snapshotOf.sessionStore.events,
    said(sessionStoreCommented, anna, hoursAgo(2), 'Should an expired session also clear the store?'),
    said(sessionStoreAsked, jonas, minutesAgo(30), 'Can this return the reason it was null?'),
  ],
}

/**
 * The viewer's stack with threads on each PR: Anna's question on #41 waits on them, a bot's
 * note on #42, and on #43 a message on its main thread and a note on its banner. For the stack
 * page's Conversation and Files.
 */
const sessionStoreQuestion = codeThread(sessionStore, 'T41c', 'app/session/store.ts', 22, HUNK)
const refreshTokensNote = codeThread(refreshTokens, 'T42a', 'app/session/refresh.ts', 18, HUNK)
const BANNER_HUNK = `@@ -0,0 +1,3 @@
+<template>
+  <UAlert title="Your session ended" />
+</template>`
const sessionBannerNote = codeThread(sessionBanner, 'T43a', 'app/components/SessionBanner.vue', 2, BANNER_HUNK)

/** The code threads `stackWithThreads` adds, one on each PR of the stack. */
export const stackThreads = { sessionStoreQuestion, refreshTokensNote, sessionBannerNote }

export const stackWithThreads: PullSnapshot[] = [
  {
    ...snapshotOf.sessionStore,
    threads: [...snapshotOf.sessionStore.threads, sessionStoreQuestion],
    events: [
      ...snapshotOf.sessionStore.events,
      said(sessionStoreQuestion, anna, minutesAgo(25), 'Does the store need to be async, or is a getter enough?'),
    ],
  },
  {
    ...snapshotOf.refreshTokens,
    threads: [...snapshotOf.refreshTokens.threads, refreshTokensNote],
    events: [
      ...snapshotOf.refreshTokens.events,
      said(refreshTokensNote, coderabbit, hoursAgo(1), 'Consider clearing the timer when the session ends.'),
    ],
  },
  {
    ...snapshotOf.sessionBanner,
    threads: [...snapshotOf.sessionBanner.threads, sessionBannerNote],
    events: [
      said(mainThread(sessionBanner), jonas, minutesAgo(50), 'Should the banner offer to sign in again?'),
      said(
        sessionBannerNote,
        coderabbit,
        minutesAgo(45),
        'Screen readers won’t announce this unless it’s a live region.',
      ),
    ],
  },
]

// acme/api: a stack of the viewer's on a colleague's PR. Every PR shares a type and a label.

const TYPECHECK = { id: 'l5', name: 'typecheck', color: '1d76db' }

/** lee's PR at the bottom, approved, while its checks still run. */
const strictConfig = prIn(API, 120, {
  title: 'chore(api): turn on strict mode',
  author: lee,
  headRef: 'lee/strict-config',
  createdAt: daysAgo(3),
  updatedAt: hoursAgo(1),
  signals: signals(running, { reviewDecision: 'approved' }),
  labels: [TYPECHECK],
})
/** Ready to merge, but only along with the PR under it. */
const typedHandlers = prIn(API, 121, {
  title: 'chore(api): type the route handlers',
  author: sam,
  baseRef: 'lee/strict-config',
  baseOid: 'h120',
  headRef: 'sam/typed-handlers',
  createdAt: daysAgo(2),
  updatedAt: hoursAgo(3),
  signals: signals(passing, { reviewDecision: 'approved' }),
  labels: [TYPECHECK],
})
/** Changes requested, failing checks and conflicts, with a thread waiting on the viewer. */
const typedQueries = prIn(API, 122, {
  title: 'chore(api): type the database queries',
  author: sam,
  baseRef: 'sam/typed-handlers',
  baseOid: 'h121',
  headRef: 'sam/typed-queries',
  createdAt: daysAgo(1),
  updatedAt: minutesAgo(30),
  signals: signals(failing, { reviewDecision: 'changes_requested', mergeable: 'conflicting' }),
  labels: [TYPECHECK],
})
const typedQueriesCode = codeThread(typedQueries, 'T122a', 'server/db/queries.ts', 14, HUNK)
/** Clean, with no reviewers yet, but it can't merge before the conflicts below it are fixed. */
const typedWebhooks = prIn(API, 123, {
  title: 'chore(api): type the webhook payloads',
  author: sam,
  baseRef: 'sam/typed-queries',
  baseOid: 'h122',
  headRef: 'sam/typed-webhooks',
  createdAt: hoursAgo(20),
  updatedAt: hoursAgo(2),
  signals: signals(passing),
  labels: [TYPECHECK],
})

/** A stack in acme/api, bottom first: lee's approved PR, then three of the viewer's. */
export const teamStack: PullSnapshot[] = [
  snapshot(strictConfig, {
    threads: [mainThread(strictConfig)],
    events: [review(strictConfig, anna, hoursAgo(2), 'APPROVED')],
  }),
  snapshot(typedHandlers, {
    threads: [mainThread(typedHandlers)],
    events: [review(typedHandlers, jonas, hoursAgo(4), 'APPROVED')],
  }),
  snapshot(typedQueries, {
    threads: [mainThread(typedQueries), typedQueriesCode],
    events: [
      review(typedQueries, anna, hoursAgo(1), 'CHANGES_REQUESTED', 'The query types drift from the schema.'),
      said(typedQueriesCode, anna, minutesAgo(30), 'Can this come from the generated schema types instead?'),
    ],
  }),
  snapshot(typedWebhooks, { threads: [mainThread(typedWebhooks)] }),
]

/**
 * The rate-limit PR with Linear's linkback comment naming its two issues, which PR view lifts
 * out as a group of links. Apart from the rest, so the inbox's stories stay as they are.
 */
export const rateLimitWithLinks: PullSnapshot = {
  ...snapshotOf.rateLimit,
  events: [
    ...snapshotOf.rateLimit.events,
    {
      ...said(
        rateMain,
        linearBot,
        daysAgo(1),
        '<!-- linear-linkback --><p><a href="https://linear.app/acme/issue/API-412/rate-limits">API-412 Rate limits for exports</a></p><p><a href="https://linear.app/acme/issue/API-398/export-api">API-398 Export API</a></p>',
      ),
      // Links are only read from a PR's own comments, which GitHub calls issue comments.
      remote: { kind: 'issue_comment', id: 'linear-linkback', can: { edit: false, delete: false, react: true } },
    },
  ],
}

const RETRY_REPLY_HTML = [
  '<p>Like this, with the wait from the limiter:</p>',
  '<div class="highlight highlight-source-ts notranslate position-relative overflow-auto" dir="auto"><pre><span class="pl-k">const</span> <span class="pl-s1">wait</span> <span class="pl-c1">=</span> <span class="pl-s1">limit</span><span class="pl-kos">.</span><span class="pl-en">take</span><span class="pl-kos">(</span><span class="pl-s1">token</span><span class="pl-kos">)</span>\n<span class="pl-k">if</span> <span class="pl-kos">(</span><span class="pl-s1">wait</span> <span class="pl-c1">&gt;</span> <span class="pl-c1">0</span><span class="pl-kos">)</span> <span class="pl-kos">{</span>\n  <span class="pl-c">// Seconds, rounded up, as the header wants.</span>\n  <span class="pl-k">return</span> <span class="pl-k">new</span> <span class="pl-v">Response</span><span class="pl-kos">(</span><span class="pl-s">\'Too many exports\'</span><span class="pl-kos">,</span> <span class="pl-kos">{</span>\n    <span class="pl-c1">status</span>: <span class="pl-c1">429</span><span class="pl-kos">,</span>\n    <span class="pl-c1">headers</span>: <span class="pl-kos">{</span> <span class="pl-s">\'Retry-After\'</span>: <span class="pl-v">String</span><span class="pl-kos">(</span><span class="pl-v">Math</span><span class="pl-kos">.</span><span class="pl-en">ceil</span><span class="pl-kos">(</span><span class="pl-s1">wait</span> <span class="pl-c1">/</span> <span class="pl-c1">1000</span><span class="pl-kos">)</span><span class="pl-kos">)</span> <span class="pl-kos">}</span><span class="pl-kos">,</span>\n  <span class="pl-kos">}</span><span class="pl-kos">)</span>\n<span class="pl-kos">}</span></pre></div>',
  '<p>A client over the limit then sees:</p>',
  '<pre lang="http" class="notranslate"><code class="notranslate">HTTP/1.1 429 Too Many Requests\nRetry-After: 42\n</code></pre>',
].join('')

/** The rate-limit PR with jonas answering in code, in the HTML GitHub sends: its own colors, and a block it can't color. */
export const rateLimitWithCode: PullSnapshot = {
  ...snapshotOf.rateLimit,
  events: [
    ...snapshotOf.rateLimit.events,
    {
      ...said(rateCode, jonas, minutesAgo(2), 'Like this, with the wait from the limiter.'),
      bodyHtml: RETRY_REPLY_HTML,
    },
  ],
}

/** coderabbit's comment on the export's content type. */
const rabbitExportThread = codeThread(
  rateLimit,
  'T112r',
  'server/export.ts',
  18,
  `@@ -6,3 +16,3 @@ export async function exportOrders(req: Request) {
   const rows = await db.orders.findMany({ where: { token } })
   return new Response(toCsv(rows), {
     headers: { 'content-type': 'text/csv' },`,
)

/** coderabbit's comment on the anonymous bucket. */
const rabbitLimitThread = codeThread(
  rateLimit,
  'T112l',
  'server/rateLimit.ts',
  10,
  `@@ -0,0 +8,3 @@
+    take(key: string | null): number {
+      const now = Date.now()
+      const id = key ?? 'anonymous'`,
)

/** The rate-limit PR with two threads of coderabbit's. */
export const botThreadsSnapshot: PullSnapshot = {
  ...snapshotOf.rateLimit,
  threads: [...snapshotOf.rateLimit.threads, rabbitExportThread, rabbitLimitThread],
  events: [
    ...snapshotOf.rateLimit.events,
    said(
      rabbitExportThread,
      coderabbit,
      hoursAgo(3),
      'The file has no byte order mark, so Excel reads it as Windows-1252.',
    ),
    said(
      rabbitLimitThread,
      coderabbit,
      hoursAgo(3),
      'Requests without a token all share the anonymous bucket, so one busy script can lock out every other anonymous caller.',
    ),
  ],
}

/** Many open PRs in one repo, for lists that have to scroll. */
export const crowdedSnapshots: PullSnapshot[] = Array.from({ length: 28 }, (_, i) => {
  const number = 200 + i
  const author = [anna, jonas, lee][i % 3] ?? anna
  const p = prIn(WEB, number, {
    title: `Tidy up module ${String(i + 1)} of the old dashboard`,
    author,
    headRef: `${author.login}/tidy-${String(number)}`,
    createdAt: daysAgo(10 - (i % 10)),
    updatedAt: hoursAgo(i + 1),
    signals: signals(i % 4 === 0 ? failing : passing),
    reviewRequests: i % 2 === 0 ? [{ kind: 'user', login: 'sam' }] : [],
  })
  const main = mainThread(p)
  return snapshot(p, { threads: [main], events: [said(main, author, hoursAgo(i + 1), 'Ready for another look.')] })
})

/** sam's comment on the rate-limit PR's line 10, so far only in their unsubmitted review. */
export const pendingThread: ThreadRecord = {
  ...codeThread(rateLimit, 'T112p', 'server/export.ts', 10, RATE_HUNK),
  can: { reply: false, resolve: false, unresolve: false },
}

const pendingComment: ConvEvent = {
  ...said(pendingThread, sam, minutesAgo(2), 'Could this log the token’s owner too, so we can see who runs into it?'),
  pending: true,
  remote: { kind: 'review_comment', id: 'T112p-1', can: { edit: true, delete: true, react: false } },
}

/** The rate-limit PR with that review in progress. */
export const reviewInProgress: PullSnapshot = {
  ...snapshotOf.rateLimit,
  threads: [...snapshotOf.rateLimit.threads, pendingThread],
  events: [...snapshotOf.rateLimit.events, pendingComment],
  pendingReview: { id: 'R112p' },
}

/** coderabbit's approval of the rate-limit PR, which says enough to be a thread of its own. */
export const botReviewThread: ThreadRecord = { ...rateMain, key: `${rateLimit.key}:r:R112`, kind: 'review_summary' }

/** The rate-limit PR with that approval. */
export const rateLimitWithBotReview: PullSnapshot = {
  ...snapshotOf.rateLimit,
  threads: [...snapshotOf.rateLimit.threads, botReviewThread],
  events: [
    ...snapshotOf.rateLimit.events,
    {
      ...review(rateLimit, coderabbit, hoursAgo(2), 'APPROVED', 'Only nits. The limiter’s doc comment is out of date.'),
      threadKey: botReviewThread.key,
    },
  ],
}
