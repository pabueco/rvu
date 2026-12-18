import type { FileChange } from '@core/domain/prFiles'
import type { PrFiles } from '~/composables/files/load'
import type { StoryHistory } from '../platform/tauri'
import { prs } from './prs'

// The rate-limit PR's changes: what Files lists, and the text on each side of the diff.

interface SampleFile {
  change: FileChange
  old: string
  new: string
}

const sample = (
  path: string,
  status: FileChange['status'],
  old: string,
  next: string,
  patch: string,
  additions: number,
  deletions: number,
): SampleFile => ({
  change: { path, previousPath: null, status, additions, deletions, blobSha: `blob:${path}`, patch },
  old,
  new: next,
})

const samples: SampleFile[] = [
  sample(
    'server/export.ts',
    'modified',
    `import { db } from './db'
import { toCsv } from './csv'

export async function exportOrders(req: Request) {
  const token = req.headers.get('authorization')
  const rows = await db.orders.findMany({ where: { token } })
  return new Response(toCsv(rows), {
    headers: { 'content-type': 'text/csv' },
  })
}
`,
    `import { db } from './db'
import { toCsv } from './csv'
import { rateLimit } from './rateLimit'

const limit = rateLimit({ perMinute: 10 })

export async function exportOrders(req: Request) {
  const token = req.headers.get('authorization')
  const wait = limit.take(token)
  if (wait > 0) {
    return new Response('Too many exports', {
      status: 429,
      headers: { 'retry-after': String(Math.ceil(wait / 1000)) },
    })
  }
  const rows = await db.orders.findMany({ where: { token } })
  return new Response(toCsv(rows), {
    headers: { 'content-type': 'text/csv' },
  })
}
`,
    `@@ -1,8 +1,18 @@
 import { db } from './db'
 import { toCsv } from './csv'
+import { rateLimit } from './rateLimit'
+
+const limit = rateLimit({ perMinute: 10 })
 
 export async function exportOrders(req: Request) {
   const token = req.headers.get('authorization')
+  const wait = limit.take(token)
+  if (wait > 0) {
+    return new Response('Too many exports', {
+      status: 429,
+      headers: { 'retry-after': String(Math.ceil(wait / 1000)) },
+    })
+  }
   const rows = await db.orders.findMany({ where: { token } })
   return new Response(toCsv(rows), {
     headers: { 'content-type': 'text/csv' },`,
    10,
    0,
  ),
  sample(
    'server/rateLimit.ts',
    'added',
    ``,
    `/** A token bucket per key: \`perMinute\` takes, refilled evenly. */
export function rateLimit({ perMinute }: { perMinute: number }) {
  const buckets = new Map<string, { tokens: number; at: number }>()
  const refillMs = 60_000 / perMinute

  return {
    /** Milliseconds to wait before \`key\` may take again, or 0 when it took now. */
    take(key: string | null): number {
      const now = Date.now()
      const id = key ?? 'anonymous'
      const bucket = buckets.get(id) ?? { tokens: perMinute, at: now }
      bucket.tokens = Math.min(perMinute, bucket.tokens + (now - bucket.at) / refillMs)
      bucket.at = now
      buckets.set(id, bucket)
      if (bucket.tokens < 1) return Math.ceil((1 - bucket.tokens) * refillMs)
      bucket.tokens -= 1
      return 0
    },
  }
}
`,
    `@@ -0,0 +1,20 @@
+/** A token bucket per key: \`perMinute\` takes, refilled evenly. */
+export function rateLimit({ perMinute }: { perMinute: number }) {
+  const buckets = new Map<string, { tokens: number; at: number }>()
+  const refillMs = 60_000 / perMinute
+
+  return {
+    /** Milliseconds to wait before \`key\` may take again, or 0 when it took now. */
+    take(key: string | null): number {
+      const now = Date.now()
+      const id = key ?? 'anonymous'
+      const bucket = buckets.get(id) ?? { tokens: perMinute, at: now }
+      bucket.tokens = Math.min(perMinute, bucket.tokens + (now - bucket.at) / refillMs)
+      bucket.at = now
+      buckets.set(id, bucket)
+      if (bucket.tokens < 1) return Math.ceil((1 - bucket.tokens) * refillMs)
+      bucket.tokens -= 1
+      return 0
+    },
+  }
+}`,
    20,
    0,
  ),
  sample(
    'server/export.test.ts',
    'modified',
    `import { exportOrders } from './export'

it('exports csv', async () => {
  const res = await exportOrders(request())
  expect(res.headers.get('content-type')).toBe('text/csv')
})
`,
    `import { exportOrders } from './export'

it('exports csv', async () => {
  const res = await exportOrders(request())
  expect(res.headers.get('content-type')).toBe('text/csv')
})

it('answers 429 with Retry-After over the limit', async () => {
  for (let i = 0; i < 10; i++) await exportOrders(request())
  const res = await exportOrders(request())
  expect(res.status).toBe(429)
  expect(res.headers.get('retry-after')).toBe('6')
})
`,
    `@@ -4,3 +4,10 @@
   const res = await exportOrders(request())
   expect(res.headers.get('content-type')).toBe('text/csv')
 })
+
+it('answers 429 with Retry-After over the limit', async () => {
+  for (let i = 0; i < 10; i++) await exportOrders(request())
+  const res = await exportOrders(request())
+  expect(res.status).toBe(429)
+  expect(res.headers.get('retry-after')).toBe('6')
+})`,
    7,
    0,
  ),
  sample(
    'docs/limits.md',
    'modified',
    `# Limits

Exports have no limit.
`,
    `# Limits

Exports are capped at 10 a minute per token. Over the limit, the API answers
429 with a Retry-After header in seconds.
`,
    `@@ -1,3 +1,4 @@
 # Limits
 
-Exports have no limit.
+Exports are capped at 10 a minute per token. Over the limit, the API answers
+429 with a Retry-After header in seconds.`,
    2,
    1,
  ),
]

const pr = prs.rateLimit

/** The PR's files as the Files tab has them once loaded from GitHub. */
export const prFiles: PrFiles = {
  prKey: pr.key,
  headOid: pr.headOid,
  remote: { status: 'ready', value: samples.map(s => s.change) },
  local: { status: 'unavailable', reason: 'no_checkout' },
  viewed: { 'docs/limits.md': 'viewed' },
  localMarks: {},
}

/**
 * The Files state with a local branch `ahead` commits ahead of GitHub's head `headOid`, or on it
 * when none, as the Remote / Local / Difference switch needs it.
 */
export const prFilesWithLocal = (headOid: string, ahead: number): PrFiles => ({
  ...prFiles,
  headOid,
  local: {
    status: 'ready',
    value: {
      tip: ahead ? 'l2' : headOid,
      mergeBase: pr.baseOid,
      files: [],
      sync: ahead ? { kind: 'ahead', commits: ahead } : { kind: 'in_sync' },
      counts: { ahead, behind: 0 },
      difference: { status: 'ready', value: [] },
    },
  },
})

const EDITED_LOCALLY = 'server/rateLimit.ts'

/**
 * The Files state where export.ts was seen before a push changed it, and a local commit on GitHub's head
 * edits the rate limiter, as the file rows' status icons say.
 */
export const prFilesChangedSinceSeen: PrFiles = {
  ...prFiles,
  viewed: { ...prFiles.viewed, 'server/export.ts': 'dismissed' },
  local: {
    status: 'ready',
    value: {
      tip: 'l1',
      mergeBase: pr.baseOid,
      files: samples.map(({ change }) =>
        change.path === EDITED_LOCALLY ? { ...change, blobSha: `blob:${EDITED_LOCALLY}:edited` } : change,
      ),
      sync: { kind: 'ahead', commits: 1 },
      counts: { ahead: 1, behind: 0 },
      difference: { status: 'ready', value: [] },
    },
  },
}

/** The checkout's history for the PR: its head sits on its base, so the base is the merge base. */
export const prFilesHistory: StoryHistory = {
  parents: { [pr.baseOid]: [], [pr.headOid]: [pr.baseOid] },
  diffs: {},
}

/** Both sides of each file with the PR's head at `head`, keyed `${commit}:${path}` as the story's git looks them up. */
export const fileTextsAt = (head: string): Record<string, string> =>
  Object.fromEntries(
    samples.flatMap(s => [
      [`${pr.baseOid}:${s.change.path}`, s.old],
      [`${head}:${s.change.path}`, s.new],
    ]),
  )

export const fileTexts = fileTextsAt(pr.headOid)

const LONG_FILE = 'server/limits.ts'
const longOld = Array.from({ length: 260 }, (_, i) => `export const limit${i + 1} = ${i + 1}`)
/** Every 50th line from line 10 changes, so 43 unchanged lines sit between hunks, and the diff is taller than the pane. */
const LONG_CHANGES = [10, 60, 110, 160, 210]
const longNew = longOld.map((line, i) => (LONG_CHANGES.includes(i + 1) ? `${line} * 2` : line))

/** A hunk around the one changed line `at`, with three lines of context on each side. */
function longHunk(at: number): string {
  const context = (from: number, to: number) => longOld.slice(from - 1, to).map(line => ` ${line}`)
  return [
    `@@ -${at - 3},7 +${at - 3},7 @@`,
    ...context(at - 3, at - 1),
    `-${longOld[at - 1]}`,
    `+${longNew[at - 1]}`,
    ...context(at + 1, at + 3),
  ].join('\n')
}

const longFile = sample(
  LONG_FILE,
  'modified',
  `${longOld.join('\n')}\n`,
  `${longNew.join('\n')}\n`,
  LONG_CHANGES.map(longHunk).join('\n'),
  LONG_CHANGES.length,
  LONG_CHANGES.length,
)

/** The Files state and file texts with a long file added, whose hunks have hidden lines between them to show. */
export const longFileFixture = {
  path: LONG_FILE,
  prFiles: {
    ...prFiles,
    remote: { status: 'ready', value: [...samples, longFile].map(s => s.change) },
  } satisfies PrFiles,
  files: {
    ...fileTexts,
    [`${pr.baseOid}:${LONG_FILE}`]: longFile.old,
    [`${pr.headOid}:${LONG_FILE}`]: longFile.new,
  },
}

const MANY_LINES = Array.from(
  { length: 3000 },
  (_, i) => `export const limit${i + 1} = rateLimit({ perMinute: ${i + 1} })`,
)
const manyLimits = sample(
  'server/limits.generated.ts',
  'added',
  '',
  `${MANY_LINES.join('\n')}\n`,
  [`@@ -0,0 +1,${MANY_LINES.length} @@`, ...MANY_LINES.map(line => `+${line}`)].join('\n'),
  MANY_LINES.length,
  0,
)

/** The Files state and file texts with a generated file of 3,000 limits, each line a match for `limit`. */
export const manyMatchesFixture = {
  prFiles: {
    ...prFiles,
    remote: { status: 'ready', value: [...samples, manyLimits].map(s => s.change) },
  } satisfies PrFiles,
  files: { ...fileTexts, [`${pr.headOid}:${manyLimits.change.path}`]: manyLimits.new },
}
