import { newItem, newReport, type Item, type ItemFields, type Report, type ReportFields } from '@core/agents/reports'
import type { CodeVersion, Reference } from '@core/agents/references'
import { agents } from './agents'
import { prs, threads } from './prs'
import { minutesAgo } from './time'

// What agents reported on the rate-limit PR: a review with something to decide, an explanation with nothing to, and a
// session that worked on the comments.

const { key: prKey, baseOid, headOid } = prs.rateLimit
const [claude] = agents

const code: CodeVersion = { base: baseOid, head: headOid, snapshot: false }

const lines = (path: string, start: number, end: number): Reference => ({ kind: 'lines', path, at: 'head', start, end })

const reportBy = (key: string, actionName: string, minutes: number, fields: ReportFields): Report =>
  newReport(fields, {
    prKey,
    key,
    code,
    runId: `run-${key}`,
    actionName,
    agent: { id: claude!.id, name: claude!.name, sessionId: `session-${key}` },
    folder: '/Users/sam/Library/Application Support/rvu/worktrees/acme/api/112',
    at: minutesAgo(minutes),
  })

const itemOf = (
  report: Report,
  key: string,
  fields: Pick<ItemFields, 'title' | 'text'> & Partial<ItemFields>,
  extra: Partial<Item> = {},
): Item => ({
  ...newItem(
    { references: [], labels: [], needsYou: false, important: false, ...fields },
    { prKey, key, reportKey: report.key, runId: report.runId, code, at: report.at },
  ),
  ...extra,
})

/** What the PR does, with nothing to decide. */
const explain = reportBy('r1', 'Explain', 14, {
  title: 'What the rate limit changes',
  introduction:
    'The export endpoint takes at most 10 requests a minute per token [1]. Everything else stays as it was.',
  references: [lines('server/export.ts', 9, 15)],
})

/** A review, with items in every state. */
const review = reportBy('r2', 'Review', 12, {
  title: 'Exports stream, and one failure gets worse',
  introduction: 'The limit holds per token [1]. A failure halfway through an export is the one regression.',
  references: [lines('server/export.ts', 9, 12)],
})

/** A session in the terminal, on the PR's comments. */
const address = reportBy('r3', 'Address comments', 2, {
  title: 'The comments on the limit',
  introduction: 'One is fixed, one needs your word.',
  references: [],
})

export const reports = { explain, review, address }

export const items = {
  bucket: itemOf(explain, 'i1', {
    title: 'Each token has a bucket of its own',
    text: 'A bucket refills evenly over the minute [1], so a token that waits gets its next export early.',
    references: [lines('server/rateLimit.ts', 8, 18)],
  }),

  cutOff: itemOf(review, 'i2', {
    title: 'A failure halfway saves a cut-off file',
    text: '**Before:** a failing query returned 500, and the app showed an error.\n\n**Now:** rows go out with 200 before the query ends [1]. If it fails halfway, the app saves a cut-off file as if it were complete.',
    references: [lines('server/export.ts', 16, 19), { kind: 'file', path: 'server/export.test.ts' }],
    labels: ['Bug', 'Export'],
    needsYou: true,
    important: true,
  }),
  anonymous: itemOf(review, 'i3', {
    title: 'Requests without a token share one bucket',
    text: 'One busy script can lock out every other anonymous caller [1].',
    references: [lines('server/rateLimit.ts', 10, 10)],
    labels: ['Behavior'],
    needsYou: true,
  }),
  agreed: itemOf(
    review,
    'i4',
    {
      title: 'The limit isn’t in the docs',
      text: 'Nothing tells API users about the 429 and its `Retry-After`.',
      labels: ['Docs'],
      needsYou: true,
    },
    { answer: { kind: 'agree', note: 'In the API reference, not the README.', at: minutesAgo(9) } },
  ),
  dismissed: itemOf(
    review,
    'i5',
    {
      title: 'rateLimit could be called createLimiter',
      text: 'It returns a limiter, it doesn’t limit anything itself [1].',
      references: [lines('server/rateLimit.ts', 2, 2)],
      labels: ['Naming'],
    },
    { answer: { kind: 'dismiss', note: 'Same as the other helpers.', at: minutesAgo(8) } },
  ),
  doneByAgent: itemOf(
    review,
    'i6',
    {
      title: 'No test goes over the limit',
      text: 'The tests make a single export, so the 429 is never reached [1].',
      references: [lines('server/export.ts', 10, 15)],
      labels: ['Tests'],
      needsYou: true,
    },
    { answer: { kind: 'done', note: 'Added a test with eleven exports.', at: minutesAgo(2), by: claude!.name } },
  ),

  onComment: itemOf(address, 'i7', {
    title: 'A request over the limit doesn’t use up a slot',
    text: 'sam asked what happens over the limit [1]. It answers 429 with `Retry-After` [2], and takes nothing from the bucket. Should that be in a comment in the code?',
    references: [{ kind: 'comment', threadKey: threads.rateCode.key }, lines('server/export.ts', 10, 15)],
    needsYou: true,
  }),
  onItem: itemOf(address, 'i8', {
    title: 'The test for the limit is there',
    text: 'It makes eleven exports and expects the last one to wait, which settles [1].',
    references: [{ kind: 'item', itemKey: 'i6' }],
  }),
}
