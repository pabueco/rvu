import { comment } from '@core/testing/builders'
import type { CompareResult } from '@core/sync/interfaces'
import type { ConvEvent, PullSnapshot } from '@core/domain/types'
import { jonas, sam } from './people'
import { hoursAgo, minutesAgo } from './time'
import { prs, snapshotOf, threads } from './prs'

// jonas's rate-limit PR as sam left a comment on line 11 and jonas pushed after it.
// The comments and pushes carry the commits the compares are keyed by.

const thread = { ...threads.rateCode, originalRange: { start: 11, end: 11 } }
const { baseOid, key: prKey } = prs.rateLimit

const said = (id: string, actor: typeof sam, at: string, body: string, commit: string): ConvEvent => ({
  ...comment(thread.key, prKey, actor, at, body),
  id,
  bodyHtml: `<p>${body}</p>`,
  commit,
})

const pushed = (id: string, at: string, commit: string): ConvEvent => ({
  id,
  kind: 'push',
  prKey,
  at,
  actor: jonas,
  commit,
})

const snapshotWith = (events: ConvEvent[]): PullSnapshot => ({
  ...snapshotOf.rateLimit,
  threads: snapshotOf.rateLimit.threads.map(t => (t.key === thread.key ? thread : t)),
  events: [...snapshotOf.rateLimit.events.filter(e => e.threadKey !== thread.key), ...events],
})

/** The PR's own changes to export.ts at one head, as a compare against the base lists them. */
function compareWith(context: string, limitLine: string): CompareResult {
  const patch = [
    '@@ -5,1 +8,4 @@',
    context,
    '+  const wait = limit.take(token)',
    '+  if (wait > 0) {',
    `+${limitLine}`,
  ].join('\n')

  return {
    mergeBase: baseOid,
    truncated: false,
    files: [
      {
        path: 'server/export.ts',
        previousPath: null,
        status: 'modified',
        additions: 3,
        deletions: 0,
        blobSha: `blob:${limitLine}`,
        patch,
      },
    ],
  }
}

const context = "   const token = req.headers.get('authorization')"
const asked = compareWith(context, "    return new Response('Too many exports')")
const reworked = compareWith(context, '    return tooManyExports(wait)')

/** Sam's comment, then a push that rewrote line 11, then one that only restacked. */
export const codeChangedByAPush = snapshotWith([
  said('push-q', sam, hoursAgo(20), 'What does a request over the limit get?', 'c1'),
  pushed('push-1', hoursAgo(5), 'c2'),
  said('push-a', jonas, hoursAgo(4), 'Moved it into a helper.', 'c2'),
  pushed('push-2', minutesAgo(30), 'c3'),
])

/** Compares by `${base}...${head}`: c3 has the same own changes as c2. */
export const codeChangedByAPushCompares: Record<string, CompareResult> = {
  [`${baseOid}...c1`]: asked,
  [`${baseOid}...c2`]: reworked,
  [`${baseOid}...c3`]: reworked,
}

/** A push whose own changes are the same as before: only the base under it moved. */
export const onlyRestacked = snapshotWith([
  said('push-q', sam, hoursAgo(20), 'What does a request over the limit get?', 'r1'),
  pushed('push-1', minutesAgo(30), 'r2'),
])

export const onlyRestackedCompares: Record<string, CompareResult> = {
  [`${baseOid}...r1`]: asked,
  [`${baseOid}...r2`]: compareWith(
    "   const token = req.headers.get('x-token')",
    "    return new Response('Too many exports')",
  ),
}

/** The same restack, which GitHub marks outdated though the code under the comment didn't change. */
export const outdatedByARestack: PullSnapshot = {
  ...onlyRestacked,
  threads: onlyRestacked.threads.map(t => (t.key === thread.key ? { ...t, isOutdated: true, place: null } : t)),
}
