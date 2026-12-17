import { comment } from '@core/testing/builders'
import type { FileChange } from '@core/domain/prFiles'
import type { ConvEvent, PullSnapshot } from '@core/domain/types'
import type { StoryHistory } from '../platform/tauri'
import { prFiles } from './files'
import { jonas, sam } from './people'
import { hoursAgo, minutesAgo } from './time'
import { prs, snapshotOf, threads } from './prs'
import { questionsHistory } from './questions'
import { onBase, pushHistory } from './summary'

// jonas's rate-limit PR as sam left a comment on line 11 and jonas pushed after it.
// The comments and pushes carry the commits the history has.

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

/** The PR's own changes to export.ts at one head, as diffing it from the base lists them. */
function changesWith(context: string, limitLine: string): FileChange[] {
  const patch = [
    '@@ -5,1 +8,4 @@',
    context,
    '+  const wait = limit.take(token)',
    '+  if (wait > 0) {',
    `+${limitLine}`,
  ].join('\n')

  return [
    {
      path: 'server/export.ts',
      previousPath: null,
      status: 'modified',
      additions: 3,
      deletions: 0,
      // Without spaces, which git's raw lines split on.
      blobSha: `blob:${limitLine.trim().replaceAll(' ', '_')}`,
      patch,
    },
  ]
}

const context = "   const token = req.headers.get('authorization')"
const asked = changesWith(context, "    return new Response('Too many exports')")
const reworked = changesWith(context, '    return tooManyExports(wait)')

/** Sam's comment, then a push that rewrote line 11, then one that only restacked. */
export const codeChangedByAPush = snapshotWith([
  said('push-q', sam, hoursAgo(20), 'What does a request over the limit get?', 'c1'),
  pushed('push-1', hoursAgo(5), 'c2'),
  said('push-a', jonas, hoursAgo(4), 'Moved it into a helper.', 'c2'),
  pushed('push-2', minutesAgo(30), 'c3'),
])

/** c3 has the same own changes as c2. */
export const codeChangedByAPushHistory: StoryHistory = onBase(baseOid, { c1: asked, c2: reworked, c3: reworked })

/** A push whose own changes are the same as before: only the base under it moved. */
export const onlyRestacked = snapshotWith([
  said('push-q', sam, hoursAgo(20), 'What does a request over the limit get?', 'r1'),
  pushed('push-1', minutesAgo(30), 'r2'),
])

export const onlyRestackedHistory: StoryHistory = onBase(baseOid, {
  r1: asked,
  r2: changesWith("   const token = req.headers.get('x-token')", "    return new Response('Too many exports')"),
})

/** The same restack, which GitHub marks outdated though the code under the comment didn't change. */
export const outdatedByARestack: PullSnapshot = {
  ...onlyRestacked,
  threads: onlyRestacked.threads.map(t => (t.key === thread.key ? { ...t, isOutdated: true, place: null } : t)),
}

// A later push, 9be012a, which jonas made after the agents read the PR: it streams the rows, changing line 17 of export.ts.

export const laterHead = '9be012a5c31'

const prChanges = prFiles.remote.status === 'ready' ? prFiles.remote.value : []
const reworkedFiles: FileChange[] = prChanges.map(file =>
  file.path === 'server/export.ts'
    ? {
        ...file,
        additions: file.additions + 1,
        deletions: 1,
        blobSha: 'blob:server/export.ts:streamed',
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

const laterPushes = pushHistory({ ...prs.rateLimit, headOid: laterHead }, [
  { after: prs.rateLimit.headOid, before: null, at: hoursAgo(20), actor: jonas },
  { after: laterHead, before: prs.rateLimit.headOid, at: minutesAgo(5), actor: jonas },
])

/** The PR at the later head. */
export const pushedLater = (snapshot: PullSnapshot): PullSnapshot => ({
  ...snapshot,
  pr: { ...snapshot.pr, headOid: laterHead },
  events: [...snapshot.events, ...laterPushes.events],
  pushActivity: laterPushes.pushActivity,
  pushActivityHead: laterPushes.pushActivityHead,
})
