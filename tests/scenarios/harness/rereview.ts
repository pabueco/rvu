// The re-review worlds the summary and Catch up scenarios share: anna's PR the viewer reviewed, then anna pushed to.
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { FileChange } from '@core/domain/prFiles'
import type { ConvEvent } from '@core/domain/types'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { addRepoToDb, type World } from './world'

export const CHECKOUT = '/src/r'

/** A head's own change to `a.ts`, which adds `line`, the line the viewer commented on. */
export const addingLine = (line: string) => [
  fileChange('a.ts', {
    status: 'added',
    patch: `@@ -0,0 +1,1 @@\n+${line}`,
    // Without spaces, which git's raw lines split on.
    blobSha: `blob:${line.replaceAll(' ', '_')}`,
  }),
]

/** anna's PR `number`: the viewer reviewed `reviewed` with a comment on line 1 of a.ts, then anna pushed `pushed`, which rewrote it. */
export function reviewedPr(number: number, reviewed: string, pushed: string) {
  const theirs = pr(number, { author: anna, headOid: pushed })
  const thread = codeThread(theirs, `T${number}`, { path: 'a.ts', originalRange: { start: 1, end: 1 } })
  const review: ConvEvent = {
    id: `R${number}`,
    kind: 'review',
    prKey: theirs.key,
    at: '2025-12-31T10:00:00Z',
    actor: me,
    body: 'One thing',
    reviewState: 'COMMENTED',
    commit: reviewed,
  }
  const asked = {
    ...comment(thread.key, theirs.key, me, '2025-12-31T10:00:00Z'),
    commit: reviewed,
    reviewId: review.id,
  }
  const push: ConvEvent = {
    id: `P${number}-${pushed}`,
    kind: 'push',
    prKey: theirs.key,
    at: '2025-12-31T11:00:00Z',
    actor: anna,
    commit: pushed,
  }

  return { theirs, thread, seeded: snapshot(theirs, { threads: [thread], events: [review, asked, push] }) }
}

/**
 * A checkout where each of `heads` adds its own line to a.ts on the base, plus the files `alsoChanged` gives it,
 * and has none of them until it fetches them.
 */
export async function checkoutWith(world: World, heads: string[], alsoChanged: Record<string, FileChange[]> = {}) {
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], ...Object.fromEntries(heads.map(head => [head, ['base']])) },
    diffs: Object.fromEntries(
      heads.map(head => [`base..${head}`, [...addingLine(`return ${head}`), ...(alsoChanged[head] ?? [])]]),
    ),
    unfetched: heads,
  })
  await addRepoToDb(world, 'o/r')
  await new SqliteStore(world.db).setSetting('checkouts', { 'o/r': CHECKOUT })
}
