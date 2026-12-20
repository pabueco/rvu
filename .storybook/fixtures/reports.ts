import {
  newItem,
  withDraft,
  type AgentResponse,
  type Item,
  type ItemFields,
  type Report,
  type ReportFields,
} from '@core/agents/reports'
import type { CodeVersion, ItemReference, Reference } from '@core/agents/references'
import type { Inspection } from '@core/actions/inspection'
import { newCommentDraft, type Draft } from '@core/drafts/drafts'
import { agents } from './agents'
import { prs, threads } from './prs'
import { answeredTurn, prConversation, runningTurn } from './questions'
import { minutesAgo } from './time'

// What agents reported on the rate-limit PR: a review with something to decide, an explanation with nothing to, and a
// session that worked on the comments.

const { key: prKey, baseOid, headOid } = prs.rateLimit
const [claude] = agents

const code: CodeVersion = { base: baseOid, head: headOid, snapshot: false }

const lines = (path: string, start: number, end: number) =>
  ({ kind: 'lines', path, at: 'head', start, end }) satisfies Reference

/** Lines the item also shows at, in the diff. */
const linesShown = (path: string, start: number, end: number): ItemReference => ({
  ...lines(path, start, end),
  showHere: true,
})

const reportBy = (key: string, actionName: string, minutes: number, fields: ReportFields): Report => ({
  ...fields,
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

const codex = { id: null, name: 'Codex' }

/** The checker read the same lines and finds the item right. */
export const codexAgrees: AgentResponse = {
  agent: codex,
  kind: 'agree',
  note: 'The route returns before the query runs, so the status is already sent.',
  references: [],
  code,
  runId: 'run-check',
  at: minutesAgo(5),
}

/** The checker read the code and finds the item wrong, with the lines that show it. */
export const codexDisagrees: AgentResponse = {
  agent: codex,
  kind: 'disagree',
  note: 'The handler awaits the first query before it writes the status, so a failure there still answers 500. Only a failure after the first row is cut off.',
  references: [lines('server/export.ts', 10, 15)],
  code,
  runId: 'run-check',
  at: minutesAgo(5),
}

export const items = {
  bucket: itemOf(explain, 'i1', {
    title: 'Each token has a bucket of its own',
    text: 'A bucket refills evenly over the minute [1], so a token that waits gets its next export early.',
    references: [lines('server/rateLimit.ts', 8, 18)],
  }),

  cutOff: itemOf(review, 'i2', {
    title: 'A failure halfway saves a cut-off file',
    text: '**Before:** a failing query returned 500, and the app showed an error.\n\n**Now:** rows go out with 200 before the query ends [1]. If it fails halfway, the app saves a cut-off file as if it were complete.',
    references: [linesShown('server/export.ts', 16, 19), { kind: 'file', path: 'server/export.test.ts' }],
    labels: ['Bug', 'Export'],
    needsYou: true,
    important: true,
  }),
  anonymous: itemOf(review, 'i3', {
    title: 'Requests without a token share one bucket',
    text: 'One busy script can lock out every other anonymous caller [1].',
    references: [linesShown('server/rateLimit.ts', 10, 10)],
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
      references: [linesShown('server/rateLimit.ts', 2, 2)],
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
      references: [linesShown('server/export.ts', 10, 15)],
      labels: ['Tests'],
      needsYou: true,
    },
    {
      answer: { kind: 'agree', note: 'One test is enough.', at: minutesAgo(2) },
      responses: [
        {
          agent: { id: claude!.id, name: claude!.name },
          kind: 'done',
          note: 'Added a test with eleven exports.',
          references: [],
          code: null,
          runId: 'run-1',
          at: minutesAgo(2),
        },
      ],
    },
  ),

  checkerAgrees: itemOf(
    review,
    'i10',
    {
      title: 'Exports no longer wait for the whole file',
      text: 'Rows go out as the query returns them [1].',
      references: [linesShown('server/export.ts', 16, 19)],
      labels: ['Behavior'],
      needsYou: true,
    },
    { responses: [codexAgrees] },
  ),
  checkerDisagrees: itemOf(
    review,
    'i11',
    {
      title: 'Every failure saves a cut-off file',
      text: 'Whatever fails, the app saves what it got as if it were complete [1].',
      references: [linesShown('server/export.ts', 16, 19)],
      labels: ['Problems'],
      needsYou: true,
    },
    { responses: [codexDisagrees] },
  ),

  onComment: itemOf(address, 'i7', {
    title: 'A request over the limit doesn’t use up a slot',
    text: 'sam asked what happens over the limit [1]. It answers 429 with `Retry-After` [2], and takes nothing from the bucket. Should that be in a comment in the code?',
    references: [
      { kind: 'comment', threadKey: threads.rateCode.key, showHere: true },
      lines('server/export.ts', 10, 15),
    ],
    needsYou: true,
  }),
  answeredComment: itemOf(
    address,
    'i9',
    {
      title: 'A test covers the 429 now',
      text: 'It makes eleven exports, as asked in [1].',
      references: [{ kind: 'comment', threadKey: threads.rateCode.key, showHere: true }],
    },
    { answer: { kind: 'agree', note: '', at: minutesAgo(1) } },
  ),
  /** Marked on the comment, and checked by Codex, who finds it wrong. */
  disagreedOnComment: itemOf(
    review,
    'i13',
    {
      title: 'A failed export leaves no file',
      text: 'The answer to [1]: the download fails before the first row.',
      references: [{ kind: 'comment', threadKey: threads.rateCode.key, showHere: true }],
    },
    { responses: [codexDisagrees] },
  ),
  onItem: itemOf(address, 'i8', {
    title: 'The test for the limit is there',
    text: 'It makes eleven exports and expects the last one to wait, which settles [1].',
    references: [{ kind: 'item', itemKey: 'i6' }],
  }),
}

/** Marked on `items.cutOff`, which it shows under. Apart from `items`, so only the story that wants it has it. */
export const problemUnder = itemOf(
  review,
  'i12',
  {
    title: 'The app saves a cut-off file',
    text: 'It saves whatever arrived before the failure [1].',
    references: [{ kind: 'item', itemKey: 'i2', showHere: true }],
    labels: ['Problems'],
  },
  { responses: [codexDisagrees] },
)

// A long one: what Explain says about a bigger PR, with nothing to decide.

const longExplain = reportBy('r4', 'Explain', 6, {
  title: 'How the limit, the docs and the retries work together',
  introduction: 'Read the limiter first, then the endpoint. The rest follows from those two.',
  references: [],
})

const longTitles = [
  'The limiter keeps one bucket per token',
  'A bucket refills evenly, not once a minute',
  'A request over the limit answers 429 before any rows are read',
  'Retry-After is in whole seconds, rounded up',
  'The limit lives in memory, so every server process counts on its own, and a restart clears the counts',
  'The endpoint makes its limiter once, when the module loads',
  'Requests without a token share one bucket',
  'The CSV is written as before',
  'The headers of a successful export stay the same',
  'The limiter knows nothing about exports, so another endpoint can use it',
  'Time comes in as a function, which the tests replace',
  'Buckets nobody used for a minute are dropped',
  'The config has no setting for the limit yet',
  'The nightly job makes six exports, so it stays below ten',
  'The client already waits on a 429',
  'The error text isn’t shown to users',
  'The test covers one export, and not the limit',
  'Nothing else imports the limiter',
  'The changelog names the new limit',
  'A rollback needs no migration',
]

export const longReport = {
  report: longExplain,
  items: longTitles.map((title, index) =>
    itemOf(longExplain, `i${index + 20}`, {
      title,
      text: 'The limiter decides this in one place [1].',
      references: [lines('server/rateLimit.ts', (index % 12) + 2, (index % 12) + 4)],
    }),
  ),
}

/** Asked about the item, and answered by a fork of the session that reported it. */
export const itemChat = prConversation('q-item', { kind: 'item', itemKey: items.cutOff.key }, [
  answeredTurn(
    runningTurn('t-item', 'Can it still answer 500 once the first rows are out?', 6),
    'No, the status goes out with the first row. What works is destroying the response, so the download fails instead of looking complete.',
    [lines('server/export.ts', 17, 17)],
    5,
  ),
])

/** The comment drafted from an item, and the item with it. */
export const itemDraft: Draft = {
  ...newCommentDraft(
    prKey,
    'from-item',
    {
      path: 'server/export.ts',
      place: { subject: 'lines', side: 'new', startSide: 'new', start: 16, end: 19 },
      commit: headOid,
    },
    minutesAgo(3),
  ),
  body: 'A failure halfway saves a cut-off file. Rows go out with 200 before the query ends.',
}
export const draftedItem = withDraft(items.cutOff, itemDraft, items.cutOff.answer, minutesAgo(3))

// The rate-limit PR's inspection: Behavior and Problems, with Codex's check on Behavior's items.

const behavior = reportBy('r20', 'Behavior', 20, {
  title: 'What the export does now',
  introduction: 'Rows go out as the query returns them [1], and a request over the limit answers 429.',
  references: [lines('server/export.ts', 9, 19)],
})

const problems = reportBy('r21', 'Problems', 19, {
  title: 'Where the export can still go wrong',
  introduction: 'One failure mode and one gap in the tests.',
  references: [],
})

export const inspected = {
  reports: [behavior, problems],
  items: [
    itemOf(
      behavior,
      'i30',
      {
        title: 'Exports no longer wait for the whole file',
        text: 'Rows go out as the query returns them [1].',
        needsYou: true,
      },
      { responses: [codexAgrees] },
    ),
    itemOf(
      behavior,
      'i31',
      {
        title: 'Every failure saves a cut-off file',
        text: 'Whatever fails, the app saves what it got [1].',
        needsYou: true,
      },
      { responses: [codexDisagrees] },
    ),
    itemOf(problems, 'i32', {
      title: 'No test goes over the limit',
      text: 'The tests make a single export, so the 429 is never reached [1].',
      needsYou: true,
    }),
  ],
  /** Both steps ran, and nothing is going. */
  record: {
    prKey,
    at: minutesAgo(21),
    head: headOid,
    steps: [
      { actionId: 'behavior', name: 'Behavior', runId: behavior.runId, checkRunId: 'run-check' },
      { actionId: 'problems', name: 'Problems', runId: problems.runId, checkRunId: null },
    ],
  } satisfies Inspection,
}
