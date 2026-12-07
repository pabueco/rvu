import { codeThread, comment } from '@core/testing/builders'
import type { FileChange } from '@core/domain/prFiles'
import type { SeenHeads } from '@core/domain/startingPoint'
import type { Actor, ConvEvent, PullRequest, PullSnapshot, PushActivity, ThreadRecord } from '@core/domain/types'
import type { PrFiles } from '~/composables/prFiles/load'
import type { StoryHistory } from '../platform/tauri'
import { fileTextsAt } from './files'
import { anna, coderabbit, fixAgent, jonas, linus, sam } from './people'
import { prs, snapshotOf, threads } from './prs'
import { daysAgo, hoursAgo, minutesAgo } from './time'

// Three PRs as the starting-point menu and the summary card find them: one sam reviewed and
// was asked to look at again, sam's own PR an agent pushed fixes to, and one sam never opened.
// Each comes with the history its heads need.

export interface SummaryFixture {
  snapshot: PullSnapshot
  history: StoryHistory
  seenHeads: Record<string, SeenHeads>
}

interface Push {
  after: string
  before: string | null
  at: string
  actor: Actor
  forced?: boolean
}

/** The pushes as GitHub's activity lists them, and as the timeline shows them. */
function pushHistory(pr: PullRequest, pushes: Push[]) {
  const activity: PushActivity[] = pushes.map(push => ({
    at: push.at,
    after: push.after,
    before: push.before,
    actor: push.actor.login,
    forced: push.forced ?? false,
  }))

  const events: ConvEvent[] = pushes.map(push => ({
    id: `${pr.key}:push:${push.after}`,
    kind: push.forced ? 'force_push' : 'push',
    prKey: pr.key,
    at: push.at,
    actor: push.actor,
    commit: push.after,
    ...(push.forced && push.before ? { replacedCommit: push.before } : {}),
  }))

  return { pushActivity: activity, pushActivityHead: pushes.at(-1)?.after ?? null, events }
}

function said(thread: ThreadRecord, actor: Actor, at: string, body: string, commit: string): ConvEvent {
  return { ...comment(thread.key, thread.prKey, actor, at, body), bodyHtml: `<p>${body}</p>`, commit }
}

/** A changed file whose patch adds `lines` from line `start`, as a compare lists it. */
function added(path: string, start: number, lines: string[], context?: string): FileChange {
  const header = context ? `@@ -${start - 1},1 +${start - 1},${lines.length + 1} @@` : `@@ -0,0 +1,${lines.length} @@`
  const body = lines.map(line => `+${line}`)

  return {
    path,
    previousPath: null,
    status: context ? 'modified' : 'added',
    additions: lines.length,
    deletions: 0,
    // Without spaces, which git's raw lines split on.
    blobSha: `blob:${path}:${lines.join('|')}`.replaceAll(' ', '_'),
    patch: [header, ...(context ? [` ${context}`] : []), ...body].join('\n'),
  }
}

/** Each head sitting on `base`, with its own changes from there. */
export function onBase(base: string, heads: Record<string, FileChange[]>): StoryHistory {
  const parents = Object.fromEntries(Object.keys(heads).map(head => [head, [base]]))
  const diffs = Object.fromEntries(Object.entries(heads).map(([head, files]) => [`${base}..${head}`, files]))
  return { parents: { [base]: [], ...parents }, diffs }
}

// jonas's rate-limit PR. linus approved s0, sam reviewed s1 with a comment on line 11 of export.ts,
// jonas replied, then s2 rewrote that line and added the limiter, coderabbit reviewed s2, and s3
// only restacked onto main.

const rateLimit: PullRequest = { ...prs.rateLimit, headOid: 's3' }
const rateCode: ThreadRecord = { ...threads.rateCode, originalRange: { start: 11, end: 11 } }

const RATE_CONTEXT = "  const token = req.headers.get('authorization')"
const exportWith = (overLimit: string) =>
  added('server/export.ts', 9, ['  const wait = limit.take(token)', '  if (wait > 0) {', overLimit], RATE_CONTEXT)
const asked = exportWith("    return new Response('Too many exports')")
const reworked = exportWith('    return tooManyExports(wait)')
const limitTest = added('server/export.test.ts', 1, ["it('caps exports', () => {})"])
const limiter = added('server/limit.ts', 1, ['export const limit = tokenBucket(10)'])

/** A review on the rate-limit PR's main thread. */
function rateReview(
  actor: Actor,
  at: string,
  body: string,
  reviewState: ConvEvent['reviewState'],
  commit: string,
): ConvEvent {
  return {
    id: `${rateLimit.key}:review:${actor.login}`,
    kind: 'review',
    prKey: rateLimit.key,
    threadKey: threads.rateMain.key,
    at,
    actor,
    body,
    bodyHtml: `<p>${body}</p>`,
    reviewState,
    commit,
  }
}

const samsReview = rateReview(sam, hoursAgo(20), 'One question about the limit.', 'CHANGES_REQUESTED', 's1')
const linussApproval = rateReview(linus, hoursAgo(23), 'Looks good to me.', 'APPROVED', 's0')
const rabbitsReview = rateReview(
  coderabbit,
  hoursAgo(4),
  'Adds a token bucket in front of the export endpoint.',
  'COMMENTED',
  's2',
)

const ratePushes = pushHistory(rateLimit, [
  { after: 's0', before: null, at: rateLimit.createdAt, actor: jonas },
  { after: 's1', before: 's0', at: hoursAgo(22), actor: jonas },
  { after: 's2', before: 's1', at: hoursAgo(5), actor: jonas },
  { after: 's3', before: 's2', at: minutesAgo(30), actor: jonas, forced: true },
])

// export.ts as the Files tab reads it: s3 rewords the 429's message on line 11, under jonas's thread.
const EXPORT = 'server/export.ts'
const atReview = fileTextsAt('s1')
const reviewedExport = atReview[`s1:${EXPORT}`]!

/** The PR's files at s1 and at s3, keyed `${commit}:${path}`, for its diff since sam's review. */
export const reviewedFiles: Record<string, string> = {
  ...atReview,
  ...fileTextsAt('s3'),
  [`s3:${EXPORT}`]: reviewedExport.replace("'Too many exports'", "'Too many exports, try again in a minute'"),
}

/** s1's changes to export.ts laid onto s3's base, which is s1's too, as `git merge-file` keys them. */
export const exportMerge = `${rateLimit.baseOid}:${EXPORT} ${rateLimit.baseOid}:${EXPORT} s1:${EXPORT}`

const jonasAnswer = said(rateCode, jonas, hoursAgo(6), 'Good point, a 429 with Retry-After. On it.', 's1')

/** Someone else's PR the viewer reviewed, pushed to twice since, with a reply waiting on them. */
export const reviewedThenPushed: SummaryFixture = {
  snapshot: {
    ...snapshotOf.rateLimit,
    pr: rateLimit,
    threads: [threads.rateMain, rateCode],
    events: [
      ...snapshotOf.rateLimit.events.filter(e => e.threadKey === threads.rateMain.key),
      linussApproval,
      samsReview,
      {
        ...said(rateCode, sam, hoursAgo(20), 'What does a request over the limit get?', 's1'),
        reviewId: samsReview.id,
      },
      jonasAnswer,
      rabbitsReview,
      ...ratePushes.events,
    ],
    pushActivity: ratePushes.pushActivity,
    pushActivityHead: ratePushes.pushActivityHead,
    reviewRequestedAt: { sam: minutesAgo(10) },
    reviewRequestedBy: { sam: jonas.login },
  },
  history: {
    ...onBase(rateLimit.baseOid, {
      s0: [asked],
      s1: [asked, limitTest],
      s2: [reworked, limitTest, limiter],
      s3: [reworked, limitTest, limiter],
    }),
    merges: { [exportMerge]: { text: reviewedExport, conflicts: 0 } },
  },
  seenHeads: {
    [rateLimit.key]: { last: { head: 's3', at: minutesAgo(20) }, before: { head: 's2', at: hoursAgo(4) } },
  },
}

const rateLimiter = added('server/rateLimit.ts', 1, [
  'export function rateLimit({ perMinute }: { perMinute: number }) {',
])

/** The same PR where s2 also added the rate limiter the Files tab lists, so two of its files changed since sam's review. */
export const twoChangedSinceReview: SummaryFixture = {
  ...reviewedThenPushed,
  history: {
    ...reviewedThenPushed.history,
    ...onBase(rateLimit.baseOid, {
      s0: [asked],
      s1: [asked, limitTest],
      s2: [reworked, limitTest, rateLimiter],
      s3: [reworked, limitTest, rateLimiter],
    }),
  },
}

const samsPendingReply: ConvEvent = {
  ...said(rateCode, sam, minutesAgo(3), 'A minute is plenty for Retry-After.', 's3'),
  pending: true,
}

/** The same, where sam answered jonas on export.ts into a review that isn't submitted yet. */
export const replyInPendingReview: SummaryFixture = {
  ...reviewedThenPushed,
  snapshot: {
    ...reviewedThenPushed.snapshot,
    events: [...reviewedThenPushed.snapshot.events, samsPendingReply],
    pendingReview: {
      id: `${rateLimit.key}:pending-review`,
      comments: [
        {
          id: samsPendingReply.id,
          threadKey: rateCode.key,
          path: EXPORT,
          line: 11,
          body: samsPendingReply.body ?? '',
          bodyHtml: samsPendingReply.bodyHtml ?? '',
          url: rateCode.url,
        },
      ],
    },
  },
}

/** The same, where jonas reworked the line under sam's comment without answering it: its code changed, and nothing waits on sam there. */
export const reworkedWithoutAnswer: SummaryFixture = {
  ...twoChangedSinceReview,
  snapshot: {
    ...reviewedThenPushed.snapshot,
    events: reviewedThenPushed.snapshot.events.filter(event => event !== jonasAnswer),
  },
}

// The same PR with threads nothing touched since sam's review: coderabbit's on the test, which
// s1 added and no push changed since, and sam's own question on it, waiting on jonas.

/** A thread on line `line` of the limit's test, at s1. */
const testThread = (id: string, line: number) =>
  codeThread(rateLimit, id, {
    path: 'server/export.test.ts',
    lineRange: { start: line, end: line },
    originalRange: { start: line, end: line },
    place: { subject: 'lines', side: 'new', startSide: 'new', start: line, end: line },
    url: `${rateLimit.url}#discussion_${id}`,
  })

const testNameThread = testThread('T112b', 1)
const testSizeThread = testThread('T112c', 1)

/** reviewedThenPushed, with coderabbit's comment on the test from before sam's review, quiet since. */
export const quietSinceReview: SummaryFixture = {
  ...reviewedThenPushed,
  snapshot: {
    ...reviewedThenPushed.snapshot,
    threads: [...reviewedThenPushed.snapshot.threads, testNameThread],
    events: [
      ...reviewedThenPushed.snapshot.events,
      said(testNameThread, coderabbit, hoursAgo(21), 'Name the test after the limit it checks.', 's1'),
    ],
  },
}

/** reviewedThenPushed, where sam also asked jonas something on the test before the review, which no one answered since. */
export const waitingSinceReview: SummaryFixture = {
  ...reviewedThenPushed,
  snapshot: {
    ...reviewedThenPushed.snapshot,
    threads: [...reviewedThenPushed.snapshot.threads, testSizeThread],
    events: [
      ...reviewedThenPushed.snapshot.events,
      said(testSizeThread, sam, hoursAgo(21), 'Should this also cover a burst of 11?', 's1'),
    ],
  },
}

// The same PR stacked on jonas's export-queue PR, which isn't saved. s0 and s1 went onto q0, a queue head whose
// push GitHub left off this PR's timeline, so the timeline names only q1, the head the queue was restacked from
// later. Nothing names q0, so their own changes can't be told from the queue's.

/** Someone else's stacked PR the viewer reviewed, whose head then sits on a parent push GitHub didn't record. */
export const parentPushMissing: SummaryFixture = {
  ...reviewedThenPushed,
  snapshot: {
    ...reviewedThenPushed.snapshot,
    pr: { ...rateLimit, baseRef: 'export-queue' },
    baseChanges: [{ kind: 'force_push', at: hoursAgo(10), before: 'q1', after: rateLimit.baseOid }],
  },
  history: {
    ...reviewedThenPushed.history,
    parents: {
      ...reviewedThenPushed.history.parents,
      m0: [],
      [rateLimit.baseOid]: ['m0'],
      q0: ['m0'],
      q1: ['m0'],
      s0: ['q0'],
      s1: ['q0'],
    },
  },
}

// The same PR once sam reviewed its latest head, with a question jonas hasn't answered.

const samsLatestReview: ConvEvent = {
  ...samsReview,
  id: `${rateLimit.key}:review:sam-latest`,
  at: minutesAgo(15),
  body: 'The 429 reads well now.',
  bodyHtml: '<p>The 429 reads well now.</p>',
  reviewState: 'COMMENTED',
  commit: 's3',
}
const samsLatestQuestion: ConvEvent = {
  ...said(rateCode, sam, minutesAgo(15), 'Does the bucket survive a deploy?', 's1'),
  reviewId: samsLatestReview.id,
}

/** Someone else's PR the viewer reviewed at its latest head, with nothing waiting on them. */
export const reviewedLatest: SummaryFixture = {
  ...reviewedThenPushed,
  snapshot: {
    ...reviewedThenPushed.snapshot,
    pr: { ...rateLimit, reviewRequests: [] },
    events: [...reviewedThenPushed.snapshot.events, samsLatestReview, samsLatestQuestion],
    reviewRequestedAt: {},
    reviewRequestedBy: {},
  },
}

/** The same after jonas answered, without pushing: a reply waits on the viewer, and the code is as they reviewed it. */
export const answeredSinceReview: SummaryFixture = {
  ...reviewedLatest,
  snapshot: {
    ...reviewedLatest.snapshot,
    events: [
      ...reviewedLatest.snapshot.events,
      said(rateCode, jonas, minutesAgo(5), 'It doesn’t, the bucket lives in memory. Fine for now?', 's1'),
    ],
  },
}

// sam's session-store PR. coderabbit commented on the first push, and an agent pushed twice
// since: p2 changed the line under the comment, p3 added a test.

const sessionStore: PullRequest = { ...prs.sessionStore, headOid: 'p3' }

const STORE_CONTEXT = '  const session = store.read()'
const storeWith = (check: string) => added('app/session/store.ts', 14, [check, '    return null', '  }'], STORE_CONTEXT)
const storeThread = codeThread(sessionStore, 'T41a', {
  path: 'app/session/store.ts',
  lineRange: { start: 14, end: 14 },
  originalRange: { start: 14, end: 14 },
  place: { subject: 'lines', side: 'new', startSide: 'new', start: 14, end: 14 },
  url: `${sessionStore.url}#discussion_T41a`,
})
const storeTest = added('app/session/store.test.ts', 1, ["it('drops an expired session', () => {})"])

/** What GitHub lists at p3. */
const storeAtHead = [storeWith('  if (!session || session.expiresAt < Date.now()) {'), storeTest]

const storePushes = pushHistory(sessionStore, [
  { after: 'p1', before: null, at: sessionStore.createdAt, actor: sam },
  { after: 'p2', before: 'p1', at: hoursAgo(5), actor: fixAgent },
  { after: 'p3', before: 'p2', at: hoursAgo(2), actor: fixAgent },
])

/** The viewer's own PR, where a review bot commented and an agent pushed fixes while they were away. */
export const agentPushed: SummaryFixture = {
  snapshot: {
    ...snapshotOf.sessionStore,
    pr: sessionStore,
    threads: [...snapshotOf.sessionStore.threads, storeThread],
    events: [
      ...snapshotOf.sessionStore.events,
      said(storeThread, coderabbit, hoursAgo(70), 'An expired session is still returned here.', 'p1'),
      ...storePushes.events,
    ],
    pushActivity: storePushes.pushActivity,
    pushActivityHead: storePushes.pushActivityHead,
  },
  history: onBase(sessionStore.baseOid, {
    p1: [storeWith('  if (!session) {')],
    p2: [storeWith('  if (!session || session.expiresAt < Date.now()) {')],
    p3: storeAtHead,
  }),
  seenHeads: {
    [sessionStore.key]: { last: { head: 'p3', at: minutesAgo(1) }, before: { head: 'p1', at: hoursAgo(20) } },
  },
}

/** The same after sam resolved coderabbit's comment and marked both changed files viewed: nothing's left to check. */
export const agentPushedChecked: SummaryFixture & { prFiles: PrFiles } = {
  ...agentPushed,
  snapshot: {
    ...agentPushed.snapshot,
    threads: agentPushed.snapshot.threads.map(thread =>
      thread.key === storeThread.key ? { ...thread, isResolved: true } : thread,
    ),
  },
  prFiles: {
    prKey: sessionStore.key,
    headOid: sessionStore.headOid,
    remote: { status: 'ready', value: storeAtHead },
    local: { status: 'unavailable', reason: 'no_checkout' },
    viewed: Object.fromEntries(storeAtHead.map(file => [file.path, 'viewed'])),
    localMarks: {},
  },
}

/** The same before anna's approval, with coderabbit's comment resolved: nothing needs sam, and the PR waits on its reviewer. */
export const agentPushedWaiting: SummaryFixture = {
  ...agentPushed,
  snapshot: {
    ...agentPushedChecked.snapshot,
    events: agentPushedChecked.snapshot.events.filter(event => event.kind !== 'review'),
  },
}

/** Line 2 of store.ts, far from anything the agent's pushes touched. */
const typeThread = codeThread(sessionStore, 'T41b', {
  path: 'app/session/store.ts',
  lineRange: { start: 2, end: 2 },
  originalRange: { start: 2, end: 2 },
  place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 2 },
  url: `${sessionStore.url}#discussion_T41b`,
})

/** The same, where coderabbit also commented on a line no push changed, which is still open for an agent. */
export const agentPushedWithWorkLeft: SummaryFixture = {
  ...agentPushed,
  snapshot: {
    ...agentPushed.snapshot,
    threads: [...agentPushed.snapshot.threads, typeThread],
    events: [
      ...agentPushed.snapshot.events,
      said(typeThread, coderabbit, hoursAgo(70), 'Export the `Session` type from here too.', 'p1'),
    ],
  },
}

// anna's settings PR, which asks for sam's review. sam hasn't opened or reviewed it.

const settingsLayout: PullRequest = { ...prs.settingsLayout, headOid: 'n3' }
const settingsGrid = (columns: number) =>
  added('app/pages/settings.vue', 3, [`  <SettingsGrid :columns="${String(columns)}">`], '<template>')
const settingsShots = added('docs/settings.md', 1, ['![Settings](settings.png)'])

const settingsPushes = pushHistory(settingsLayout, [
  { after: 'n1', before: null, at: settingsLayout.createdAt, actor: anna },
  { after: 'n2', before: 'n1', at: daysAgo(2), actor: anna },
  { after: 'n3', before: 'n2', at: hoursAgo(1), actor: anna },
])

/** Someone else's PR the viewer was asked to review and hasn't opened. */
export const neverOpened: SummaryFixture = {
  snapshot: {
    ...snapshotOf.settingsLayout,
    pr: settingsLayout,
    threads: [threads.settingsMain],
    events: [...snapshotOf.settingsLayout.events.filter(e => e.kind === 'description'), ...settingsPushes.events],
    pushActivity: settingsPushes.pushActivity,
    pushActivityHead: settingsPushes.pushActivityHead,
  },
  history: onBase(settingsLayout.baseOid, {
    n1: [settingsGrid(2)],
    n2: [settingsGrid(3)],
    n3: [settingsGrid(3), settingsShots],
  }),
  seenHeads: {},
}
