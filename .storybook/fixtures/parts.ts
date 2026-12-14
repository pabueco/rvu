import type { Finding } from '@core/agents/findings'
import type { Part } from '@core/agents/parts'
import type { Region } from '@core/agents/regions'
import type { Review } from '@core/agents/review'
import { fileTexts } from './files'
import { findings, thoroughReview } from './findings'
import { prs } from './prs'
import { answeredTurn, prConversation, runningTurn } from './questions'
import { minutesAgo } from './time'

// A Thorough review of the rate-limit PR that broke it down first: its map, on the PR's files.

const pr = prs.rateLimit
const { baseOid, headOid } = pr
const EXPORT = 'server/export.ts'
const RATE_LIMIT = 'server/rateLimit.ts'
const EXPORT_TEST = 'server/export.test.ts'
const CSV = 'lib/csv.ts'

const at = (version: 'base' | 'head', path: string, start: number, end: number, firstLine: string, role: string) =>
  ({
    path,
    at: version,
    commit: version === 'base' ? baseOid : headOid,
    start,
    end,
    firstLine,
    role,
    changed: true,
  }) satisfies Region

const head = (path: string, start: number, end: number, firstLine: string, role: string) =>
  at('head', path, start, end, firstLine, role)

const capsExports: Part = {
  id: 'p1',
  kind: 'claim',
  order: 1,
  title: 'Caps exports at 10 a minute per token',
  summary: 'A token bucket per token, refilled evenly over the minute.',
  quote: 'Caps exports at 10 a minute per token.',
  fit: { kind: 'matches' },
  changes: [
    head(RATE_LIMIT, 1, 20, '/** A token bucket per key: `perMinute` takes, refilled evenly. */', 'the bucket'),
    head(EXPORT, 9, 9, '  const wait = limit.take(token)', 'the check'),
  ],
  moves: [],
}

const readsAfterCheck: Part = {
  id: 'p2',
  kind: 'claim',
  order: 2,
  title: 'Reads the orders only once the limit allows it',
  summary: 'The query moved below the check, so a refused export costs no database time.',
  quote: 'Refused exports never reach the database.',
  fit: { kind: 'matches' },
  changes: [],
  moves: [
    {
      from: at('base', EXPORT, 6, 6, '  const rows = await db.orders.findMany({ where: { token } })', 'the query'),
      to: head(EXPORT, 16, 16, '  const rows = await db.orders.findMany({ where: { token } })', 'the query'),
      note: 'Below the check.',
    },
  ],
}

const answers429: Part = {
  id: 'p3',
  kind: 'claim',
  order: 3,
  title: 'Answers 429 with Retry-After in seconds',
  summary: '',
  quote: 'Over the limit, the API answers 429 with a Retry-After header in seconds.',
  fit: { kind: 'partly', note: 'The body is plain text, where every other error is JSON.' },
  changes: [head(EXPORT, 10, 14, '  if (wait > 0) {', 'the refusal')],
  moves: [],
}

export const logsRefusals: Part = {
  id: 'p4',
  kind: 'claim',
  order: 4,
  title: 'Logs each refused export',
  summary: '',
  quote: 'Refusals are logged, so we can tune the limit.',
  fit: { kind: 'missing', note: 'Nothing logs a refused export.' },
  changes: [],
  moves: [],
}

const perServer: Part = {
  id: 'p5',
  kind: 'unmentioned',
  title: 'The limit is per server, not shared between them',
  summary: 'Each process keeps its own buckets, so two servers allow 20 a minute.',
  changes: [head(EXPORT, 5, 5, 'const limit = rateLimit({ perMinute: 10 })', 'the limiter')],
  moves: [],
}

const sharedBucket: Part = {
  id: 'p6',
  kind: 'unmentioned',
  title: 'Requests without a token share one bucket',
  summary: '',
  changes: [head(RATE_LIMIT, 10, 10, "      const id = key ?? 'anonymous'", 'the shared bucket')],
  moves: [],
}

const renamesCsv: Part = {
  id: 'p7',
  kind: 'mechanical',
  title: 'Renames buildCsv to toCsv',
  summary: '',
  changes: [
    head(EXPORT, 2, 2, "import { toCsv } from './csv'", 'the import'),
    head(EXPORT, 17, 17, '  return new Response(toCsv(rows), {', 'the call'),
  ],
  moves: [],
}

const importsLimit: Part = {
  id: 'p8',
  kind: 'mechanical',
  title: 'Imports the rate limiter',
  summary: '',
  changes: [head(EXPORT, 3, 3, "import { rateLimit } from './rateLimit'", 'the import')],
  moves: [],
}

const testsLimit: Part = {
  id: 'p9',
  kind: 'tests',
  covers: ['p3'],
  title: 'Tests the 429 over the limit',
  summary: '',
  changes: [head(EXPORT_TEST, 8, 13, "it('answers 429 with Retry-After over the limit', async () => {", 'the test')],
  moves: [],
}

/** Board S3's map: four claims, two changes the description leaves out, two mechanical edits, and tests. */
export const parts: Part[] = [
  capsExports,
  readsAfterCheck,
  answers429,
  logsRefusals,
  perServer,
  sharedBucket,
  renamesCsv,
  importsLimit,
  testsLimit,
]

/** The Thorough review with its map done: the docs' lines are in no part, and the lock file is generated. */
export const mapReview: Review = {
  ...thoroughReview,
  id: 'review-map',
  runId: 'run-review-map',
  sessionId: 'session-review-map',
  scope: 'map-and-findings',
  parts,
  mapped: {
    uncovered: [{ path: 'docs/limits.md', at: 'head', start: 3, end: 4 }],
    generated: ['pnpm-lock.yaml'],
  },
}

/** The same review two minutes in, with its first two parts reported. */
export const runningMapReview: Review = {
  ...mapReview,
  startedAt: minutesAgo(2),
  status: 'running',
  endedAt: null,
  exitCode: null,
  finished: null,
  parts: parts.slice(0, 2),
  mapped: null,
  readAt: null,
}

/** The CSV helpers, with the header line as each side has it. */
const csvHelpers = (headerLine: string) => `/** Quotes a value that holds a comma, a quote or a line break. */
export function quote(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  if (!/[",\\n]/.test(text)) return text
  return '"' + text.replaceAll('"', '""') + '"'
}

/** The first line: the columns' names. */
export function csvHeader(columns: string[]): string {
${headerLine}
}

/** One row, in the columns' order. */
export function toCsvLine(row: Record<string, unknown>, columns: string[]): string {
  return columns.map(column => quote(row[column])).join(',') + '\\n'
}

/** The header, then a line per row. */
export function toCsvLines(rows: Record<string, unknown>[], columns: string[]): string[] {
  return [csvHeader(columns), ...rows.map(row => toCsvLine(row, columns))]
}

export const CSV_TYPE = 'text/csv; charset=utf-8'
export const CSV_EXTENSION = '.csv'
`

/** What sits between the export and the helpers at base, so the helpers start at line 40. */
const otherExports = `
export async function exportCustomers(req: Request) {
  const token = req.headers.get('authorization')
  const rows = await db.customers.findMany({ where: { token } })
  return new Response(toCsv(rows), {
    headers: { 'content-type': 'text/csv' },
  })
}

export async function exportInvoices(req: Request) {
  const token = req.headers.get('authorization')
  const rows = await db.invoices.findMany({ where: { token } })
  return new Response(toCsv(rows), {
    headers: { 'content-type': 'text/csv' },
  })
}

export async function exportRefunds(req: Request) {
  const token = req.headers.get('authorization')
  const rows = await db.refunds.findMany({ where: { token } })
  return new Response(toCsv(rows), {
    headers: { 'content-type': 'text/csv' },
  })
}

// The CSV helpers, shared by every export above. The PR moves them to
// lib/csv.ts, so the admin report can use them without importing the
// exports.

`

/**
 * The move's two sides, for a story's `files` after the shared texts: the base export with the CSV helpers at
 * lines 40–63, and lib/csv.ts at head with them at lines 1–24, apart from the byte order mark (board S3).
 */
export const moveTexts: Record<string, string> = {
  [`${baseOid}:${EXPORT}`]:
    (fileTexts[`${baseOid}:${EXPORT}`] ?? '') +
    otherExports +
    csvHelpers("  return '\\uFEFF' + columns.map(quote).join(',') + '\\n'"),
  [`${headOid}:${CSV}`]: csvHelpers("  return columns.map(quote).join(',') + '\\n'"),
}

/** Board S3's second claim: the helpers moved to lib/csv.ts as they were, apart from one line. */
export const movesCsvHelpers: Part = {
  id: 'p10',
  kind: 'claim',
  order: 2,
  title: 'Moves the CSV helpers to lib/csv.ts',
  summary: 'csvHeader, quote and toCsvLine move from server/export.ts as they were, apart from one line.',
  quote: 'Moved the CSV helpers into lib/csv.ts so the admin report can reuse them.',
  fit: { kind: 'matches' },
  changes: [],
  moves: [
    {
      from: at(
        'base',
        EXPORT,
        40,
        63,
        '/** Quotes a value that holds a comma, a quote or a line break. */',
        'the helpers',
      ),
      to: head(CSV, 1, 24, '/** Quotes a value that holds a comma, a quote or a line break. */', 'the helpers'),
      note: 'The header line no longer starts with a byte order mark.',
    },
  ],
}

/** The map with the moved helpers among its claims, so a question about them opens in Breakdown. */
export const mapWithMove: Review = { ...mapReview, parts: [...parts, movesCsvHelpers] }

/** Asked about the moved helpers, and answered with the header line on both sides of the move. */
export const partQuestion = prConversation(
  'q-part',
  { kind: 'part', reviewId: mapWithMove.id, partId: movesCsvHelpers.id, title: movesCsvHelpers.title },
  [
    answeredTurn(
      runningTurn('t-part', 'Is dropping the byte order mark on purpose?', 12),
      'It looks deliberate: the header line in `lib/csv.ts` [1] no longer starts with the `\\uFEFF` it had in `server/export.ts` [2], and it is the only line the move changed. Without it, Excel reads the file as ANSI, so names with accents come out garbled there.',
      // Outside the seeded diff's hunks, so drawn as the files have them.
      [
        {
          ...head(CSV, 10, 10, "  return columns.map(quote).join(',') + '\\n'", 'the header line now'),
          changed: false,
        },
        {
          ...at(
            'base',
            EXPORT,
            49,
            49,
            "  return '\\uFEFF' + columns.map(quote).join(',') + '\\n'",
            'the header line before',
          ),
          changed: false,
        },
      ],
      11,
    ),
  ],
)

/** A claim whose move changed no line: quote() arrives in lib/csv.ts as it was at base. */
export const movesQuote: Part = {
  id: 'p11',
  kind: 'claim',
  order: 2,
  title: 'Moves quote to lib/csv.ts',
  summary: '',
  quote: 'Moved the CSV helpers into lib/csv.ts so the admin report can reuse them.',
  fit: { kind: 'matches' },
  changes: [],
  moves: [
    {
      from: at('base', EXPORT, 40, 45, '/** Quotes a value that holds a comma, a quote or a line break. */', 'quote'),
      to: head(CSV, 1, 6, '/** Quotes a value that holds a comma, a quote or a line break. */', 'quote'),
      note: '',
    },
  ],
}

/** f2, the missing byte order mark, on the header line where the helpers moved to. */
export const bomFinding: Finding = {
  ...findings.f2,
  regions: [head(CSV, 10, 10, "  return columns.map(quote).join(',') + '\\n'", 'the header line')],
}
