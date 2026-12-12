import type { Finding, ReviewPoint, StatusEntry } from '@core/agents/findings'
import type { Region } from '@core/agents/regions'
import type { Review } from '@core/agents/review'
import type { FileChange } from '@core/domain/prFiles'
import type { CommentPlace, ConvEvent, PullSnapshot, ThreadRecord } from '@core/domain/types'
import { newCommentDraft, type Draft } from '@core/drafts/drafts'
import type { StoryHistory } from '../platform/tauri'
import { agents } from './agents'
import { prFiles } from './files'
import { coderabbit, jonas, sam } from './people'
import { codeThread, mainThread, prs, review, said, snapshotOf } from './prs'
import { questionsHistory } from './questions'
import { reviewTypes } from './reviewTypes'
import { pushHistory } from './summary'
import { hoursAgo, minutesAgo } from './time'

// One Thorough review of the rate-limit PR, and what it found on the PR's files.

const pr = prs.rateLimit
const { baseOid, headOid } = pr
const EXPORT = 'server/export.ts'

const thorough = reviewTypes[0]!

export const thoroughReview: Review = {
  id: 'review-thorough',
  prKey: pr.key,
  typeId: thorough.id,
  typeName: thorough.name,
  scope: 'findings',
  agentId: agents[0]!.id,
  runId: 'run-review-thorough',
  sessionId: 'session-review-thorough',
  worktree: '/Users/sam/Library/Application Support/rvu/worktrees/acme/api/112',
  own: false,
  base: baseOid,
  head: headOid,
  startedAt: minutesAgo(14),
  status: 'done',
  endedAt: minutesAgo(12),
  exitCode: 0,
  finished: {
    summary: 'Exports stream now. A failure halfway is the one regression.',
    notCovered: 'admin/report.ts, which uses these helpers but isn’t in this PR.',
  },
  verdicts: [],
  parts: [],
  mapped: null,
  readAt: minutesAgo(11),
}

/** The same review, finished without a single finding. */
export const emptyReview: Review = {
  ...thoroughReview,
  finished: {
    summary: 'Exports stream now, and the limit holds per token. Nothing in the change needs a second look.',
    notCovered: thoroughReview.finished?.notCovered ?? '',
  },
}

/** The same review while its agent is still at it, three minutes in. */
export const runningReview: Review = {
  ...thoroughReview,
  startedAt: minutesAgo(3),
  status: 'running',
  endedAt: null,
  exitCode: null,
  finished: null,
  readAt: null,
}

/** The same review, ended by its agent before it finished. */
export const failedReview: Review = {
  ...thoroughReview,
  status: 'failed',
  exitCode: 1,
  finished: null,
}

/** The same review, stopped by the viewer before it finished. */
export const stoppedReview: Review = { ...thoroughReview, status: 'stopped', exitCode: null, finished: null }

/** The same review, cut off by rvu closing while it ran. */
export const interruptedReview: Review = { ...thoroughReview, status: 'interrupted', exitCode: null, finished: null }

const found: ReviewPoint = {
  reviewId: thoroughReview.id,
  typeName: thoroughReview.typeName,
  base: baseOid,
  head: headOid,
  own: false,
  at: minutesAgo(12),
}

const region = (path: string, start: number, end: number, firstLine: string, role: string, changed: boolean) =>
  ({ path, at: 'head', commit: headOid, start, end, firstLine, role, changed }) satisfies Region

/** A finding to check, as the review reported it. */
const reported = (
  key: string,
  kind: string,
  severity: Finding['severity'],
  texts: Pick<Finding, 'title' | 'before' | 'now' | 'howToCheck'>,
  regions: Region[],
): Finding => ({
  prKey: pr.key,
  key,
  order: Number(key.slice(1)),
  kind,
  severity,
  ...texts,
  regions,
  unconfirmed: '',
  threadKey: null,
  found,
  decision: null,
  history: [],
})

/** coderabbit's comment on the export's content type, which f2 repeats. */
export const rabbitThread = codeThread(
  pr,
  'T112r',
  EXPORT,
  18,
  `@@ -6,3 +16,3 @@ export async function exportOrders(req: Request) {
   const rows = await db.orders.findMany({ where: { token } })
   return new Response(toCsv(rows), {
     headers: { 'content-type': 'text/csv' },`,
)

/** The rate-limit PR with coderabbit's thread on it. */
export const findingsSnapshot: PullSnapshot = {
  ...snapshotOf.rateLimit,
  threads: [...snapshotOf.rateLimit.threads, rabbitThread],
  events: [
    ...snapshotOf.rateLimit.events,
    said(rabbitThread, coderabbit, hoursAgo(3), 'The file has no byte order mark, so Excel reads it as Windows-1252.'),
  ],
}

/** The thread GitHub gives sam's own review: a reply in it goes to the main conversation. */
export const samSummaryThread: ThreadRecord = { ...mainThread(pr), key: `${pr.key}:r:sam-bom`, kind: 'review_summary' }

/** sam's review, whose summary raised the BOM before the agent did. */
const samReview: ConvEvent = {
  ...review(pr, sam, hoursAgo(2), 'COMMENTED', 'The header line drops the BOM, so Excel will mangle accents.'),
  threadKey: samSummaryThread.key,
}

/** The rate-limit PR with sam's review summary on it. */
export const ownSummarySnapshot: PullSnapshot = {
  ...findingsSnapshot,
  threads: [...findingsSnapshot.threads, samSummaryThread],
  events: [...findingsSnapshot.events, samReview],
}

/** coderabbit's comment on the anonymous bucket, which the review says doesn't hold. */
export const rabbitLimitThread = codeThread(
  pr,
  'T112l',
  'server/rateLimit.ts',
  10,
  `@@ -0,0 +8,3 @@
+    take(key: string | null): number {
+      const now = Date.now()
+      const id = key ?? 'anonymous'`,
)

/** The rate-limit PR with coderabbit's two threads, the export's and the limit's. */
export const botThreadsSnapshot: PullSnapshot = {
  ...findingsSnapshot,
  threads: [...findingsSnapshot.threads, rabbitLimitThread],
  events: [
    ...findingsSnapshot.events,
    said(
      rabbitLimitThread,
      coderabbit,
      hoursAgo(3),
      'Requests without a token all share the anonymous bucket, so one busy script can lock out every other anonymous caller.',
    ),
  ],
}

/** The Thorough review, with its verdict on coderabbit's limit thread. */
export const judgedReview: Review = {
  ...thoroughReview,
  verdicts: [
    {
      threadKey: rabbitLimitThread.key,
      verdict: 'doesnt-hold',
      reason:
        'A request without a token gets no rows, since the query filters by token, so sharing one bucket costs anonymous callers nothing.',
      regions: [
        region('server/rateLimit.ts', 10, 10, "      const id = key ?? 'anonymous'", 'the shared bucket', true),
        region(EXPORT, 16, 16, '  const rows = await db.orders.findMany({ where: { token } })', 'the query', false),
      ],
      threadAt: hoursAgo(3),
      at: minutesAgo(12),
    },
  ],
}

/** The same review, unsure about coderabbit's limit thread instead. */
export const unsureReview: Review = {
  ...judgedReview,
  verdicts: judgedReview.verdicts.map(verdict => ({
    ...verdict,
    verdict: 'cant-tell',
    reason: 'Whether scripts export without a token isn’t in the repo. The access logs would say.',
    regions: verdict.regions.slice(0, 1),
  })),
}

const f1 = reported(
  'f1',
  'Regression',
  'high',
  {
    title: 'A failure halfway saves a cut-off file',
    before: 'A failing query returned 500, and the app showed an error.',
    now: 'Rows go out with 200 before the query ends. If it fails halfway, the status can’t change anymore, so the app saves a cut-off file as if it were complete.',
    howToCheck:
      'Make `db.orders.findMany` throw after the first page, export, and open the downloaded file: it ends mid-row.',
  },
  [
    region(EXPORT, 15, 17, '  }', 'sends the rows', true),
    region('server/export.test.ts', 3, 5, "it('exports csv', async () => {", 'the only test of a whole export', false),
  ],
)

const f2: Finding = {
  ...reported(
    'f2',
    'Regression',
    'medium',
    {
      title: 'Excel shows broken accents: the BOM is gone',
      before: 'Exports started with a byte order mark, so Excel read them as UTF-8.',
      now: 'The header line drops it. Excel opens the file as Windows-1252, and “Zoë” comes out as “ZoÃ«”.',
      howToCheck: 'Export an order whose customer is “Zoë” and open the file in Excel.',
    },
    [region(EXPORT, 15, 18, '  }', 'the header line', true)],
  ),
  unconfirmed: 'whether anyone opens these exports in Excel. Nothing in the repo says.',
  threadKey: rabbitThread.key,
}

const f3 = reported(
  'f3',
  'Naming',
  'low',
  {
    title: 'toCsv() sounds like it returns text, not a stream',
    before: '`buildCsv(query)` returned the whole CSV as a string.',
    now: '`toCsv()` returns a Transform stream, but reads like the old helper. In `new Response(toCsv(rows))` it looks like a value, not a step.',
    howToCheck: 'Read the call in `exportOrders` without the import above it.',
  },
  [region(EXPORT, 15, 17, '  }', 'where the stream is made', true)],
)

const f4: Finding = {
  ...reported(
    'f4',
    'Performance',
    'medium',
    {
      title: 'The plan’s limit is looked up for every row',
      before: 'The limit was read once per export.',
      now: '`take` reads the bucket and refills it on every call, and each row calls it.',
      howToCheck: 'Export 10,000 rows with a breakpoint in `take`.',
    },
    [region('server/rateLimit.ts', 8, 14, '    take(key: string | null): number {', 'the lookup', true)],
  ),
  decision: { kind: 'agreed', at: minutesAgo(9), handoff: null },
}

const f5: Finding = {
  ...reported(
    'f5',
    'Regression',
    'low',
    {
      title: 'Large exports may time out',
      before: 'The proxy’s 30 second limit applied to the whole export.',
      now: 'Nothing is sent until the first page is read, so a slow query can still hit it.',
      howToCheck: 'Export a year of orders through the proxy.',
    },
    [region(EXPORT, 15, 16, '  }', 'the first read', true)],
  ),
  decision: {
    kind: 'dismissed',
    at: minutesAgo(8),
    reason: 'wrong',
    note: 'streamRows reads the first page before anything is sent, and that’s where queries fail',
  },
}

const f6: Finding = {
  ...reported(
    'f6',
    'Naming',
    'low',
    {
      title: 'rowsFor could be called rowsOf',
      before: 'There was no helper.',
      now: '`rowsFor` reads like it’s for someone, not of something.',
      howToCheck: 'Read the call sites.',
    },
    [region('server/rateLimit.ts', 10, 10, "      const id = key ?? 'anonymous'", 'the name', true)],
  ),
  decision: { kind: 'dismissed', at: minutesAgo(7), reason: 'doesnt-matter', note: '' },
}

/** What the review found: three to check, one agreed, two dismissed. */
export const findings = { f1, f2, f3, f4, f5, f6 }

/** f2, repeating the viewer's own review summary instead of coderabbit's thread. */
export const f2RepeatsYours: Finding = { ...f2, threadKey: samSummaryThread.key }

// f1 after Comment on the PR: agreed, with its comment a draft on its first lines.

const commentPlace: CommentPlace = { subject: 'lines', side: 'new', startSide: 'new', start: 15, end: 17 }

export const f1Draft: Draft = {
  ...newCommentDraft(pr.key, 'f1-comment', { path: EXPORT, place: commentPlace, commit: headOid }, minutesAgo(6)),
  body: 'A failure halfway saves a cut-off file. Rows go out with 200 before the query ends.',
}

export const f1Commented: Finding = {
  ...f1,
  decision: {
    kind: 'agreed',
    at: minutesAgo(6),
    handoff: { kind: 'comment', draftKey: f1Draft.threadKey, path: EXPORT, place: commentPlace },
  },
}

// A later push, 9be012a, which jonas made after the review: it streams the rows, changing f1's lines.

export const laterHead = '9be012a5c31'

const prChanges = prFiles.remote.status === 'ready' ? prFiles.remote.value : []
const reworkedFiles: FileChange[] = prChanges.map(file =>
  file.path === EXPORT
    ? {
        ...file,
        additions: file.additions + 1,
        deletions: 1,
        blobSha: `blob:${EXPORT}:streamed`,
        patch:
          file.patch?.replace(
            '\n   return new Response(toCsv(rows), {',
            '\n-  return new Response(toCsv(rows), {\n+  return new Response(toCsvStream(rows), {',
          ) ?? null,
      }
    : file,
)

/** The PR's history with the later head on the same base. */
export const laterHistory: StoryHistory = {
  parents: { ...questionsHistory.parents, [laterHead]: [baseOid] },
  diffs: { ...questionsHistory.diffs, [`${baseOid}..${laterHead}`]: reworkedFiles },
}

const laterPushes = pushHistory({ ...pr, headOid: laterHead }, [
  { after: headOid, before: null, at: hoursAgo(20), actor: jonas },
  { after: laterHead, before: headOid, at: minutesAgo(5), actor: jonas },
])

/** The PR at the later head, which jonas pushed after the review. */
export const pushedSnapshot: PullSnapshot = {
  ...findingsSnapshot,
  pr: { ...pr, headOid: laterHead },
  events: [...findingsSnapshot.events, ...laterPushes.events],
  pushActivity: laterPushes.pushActivity,
  pushActivityHead: laterPushes.pushActivityHead,
}

const laterPoint: ReviewPoint = { ...found, reviewId: 'review-later', head: laterHead, at: minutesAgo(2) }

const later = (event: StatusEntry['event'], note: string | null, regions: Region[] = []): StatusEntry => ({
  ...laterPoint,
  event,
  note,
  regions,
})

/** f1 as a review of the later head found it: addressed, with the code that does it. */
export const f1Addressed: Finding = {
  ...f1Commented,
  history: [
    later('addressed', 'A failure now destroys the response, so the download fails instead of saving a cut-off file.', [
      {
        ...region(EXPORT, 17, 17, '  return new Response(toCsvStream(rows), {', 'the stream', true),
        commit: laterHead,
      },
    ]),
  ],
}

/** f5, dismissed, which the later review reported again. */
export const f5SeenAgain: Finding = { ...f5, history: [later('seen-again', null)] }

/** f5, dismissed, which the later review found worse: back to check. */
export const f5Worse: Finding = {
  ...f5,
  decision: null,
  history: [later('worse', 'The proxy now also waits for `toCsvStream` to start, which reads a second page first.')],
}
