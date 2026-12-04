import { ref, watch } from 'vue'
import { describe, expect, it } from 'vitest'
import { SqliteStore } from '@adapters/store/sqliteStore'
import { contentKey } from '@core/domain/prFiles'
import type { ConvEvent } from '@core/domain/types'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'

/** A head's own change to `a.ts`, which adds `line`, the line the viewer commented on. */
const addingLine = (line: string) => [
  fileChange('a.ts', {
    status: 'added',
    patch: `@@ -0,0 +1,1 @@\n+${line}`,
    // Without spaces, which git's raw lines split on.
    blobSha: `blob:${line.replaceAll(' ', '_')}`,
  }),
]

/**
 * anna's PR: the viewer reviewed `h1` with a comment on line 1 of a.ts, then anna pushed `h2`, which rewrote it.
 * Both sit on the base, and the checkout has neither until it fetches them.
 */
async function reviewedThenPushed() {
  const world = createWorld()
  const theirs = pr(1, { author: anna, headOid: 'h2' })
  const thread = codeThread(theirs, 'T1', { path: 'a.ts', originalRange: { start: 1, end: 1 } })
  const review: ConvEvent = {
    id: 'R1',
    kind: 'review',
    prKey: theirs.key,
    at: '2025-12-31T10:00:00Z',
    actor: me,
    body: 'One thing',
    reviewState: 'COMMENTED',
    commit: 'h1',
  }
  const asked = { ...comment(thread.key, theirs.key, me, '2025-12-31T10:00:00Z'), commit: 'h1', reviewId: 'R1' }
  const pushed: ConvEvent = {
    id: 'P2',
    kind: 'push',
    prKey: theirs.key,
    at: '2025-12-31T11:00:00Z',
    actor: anna,
    commit: 'h2',
  }

  world.github.seed(snapshot(theirs, { threads: [thread], events: [review, asked, pushed] }))
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'], h2: ['base'] },
    diffs: { 'base..h1': addingLine('return 1'), 'base..h2': addingLine('return 2') },
    unfetched: ['h1', 'h2'],
  })
  await addRepoToDb(world, 'o/r')
  await new SqliteStore(world.db).setSetting('checkouts', { 'o/r': CHECKOUT })

  return { world, theirs, thread }
}

async function summaryOn(app: Awaited<ReturnType<typeof boot>>, number: number) {
  await app.openPr(number)
  // After boot, so it's the booted app's own module.
  const { usePrSummary } = await import('~/composables/usePrSummary')
  const summary = usePrSummary()
  await app.settle()
  return summary
}

const changedThreads = (changes: { kind: string; changes?: { threads: readonly string[] } } | null) =>
  changes?.kind === 'ready' ? changes.changes?.threads : null

describe('the summary of what changed', () => {
  it('a synced reply on the current head takes its thread off the changed count, without a loading line', async () => {
    const { world, theirs, thread } = await reviewedThenPushed()
    const app = await boot(world)
    const summary = await summaryOn(app, 1)
    expect(changedThreads(summary.changes.value)).toEqual([thread.key])

    const kinds: string[] = []
    watch(summary.changes, changes => kinds.push(changes?.kind ?? 'none'), { flush: 'sync' })

    // "Still broken", written on today's head, so the change under the comment is answered.
    const reply = { ...comment(thread.key, theirs.key, anna, '2026-01-01T00:00:05Z'), commit: 'h2' }
    world.github.updatePullRequest(theirs.key, { updatedAt: '2026-01-01T00:00:05Z' }, [reply])
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(changedThreads(summary.changes.value)).toEqual([])
    expect(kinds).not.toContain('loading')
  })

  it('a repo without a local checkout says it couldn’t compare', async () => {
    const { world } = await reviewedThenPushed()
    const app = await boot(world)
    await app.setCheckout('o/r', null)
    const summary = await summaryOn(app, 1)
    const { NO_CHECKOUT } = await import('~/composables/workspace/history')

    expect(summary.changes.value).toEqual({ kind: 'failed', reason: NO_CHECKOUT })
    expect(world.git.fetches).toEqual([])
  })

  it('an offline fetch reads as couldn’t compare, not gone', async () => {
    const { world } = await reviewedThenPushed()
    world.git.failFetch('Could not resolve host')
    const app = await boot(world)
    const summary = await summaryOn(app, 1)
    const { goneHeads } = await import('~/composables/workspace/state')

    const changes = summary.changes.value
    expect(changes?.kind).toBe('failed')
    expect(changes?.kind === 'failed' ? changes.reason : '').toContain('Could not resolve host')
    expect(goneHeads.value.size).toBe(0)
  })

  it('picking another starting point on the same head compares again', async () => {
    const { world, theirs } = await reviewedThenPushed()
    // anna's first push made `h1`, so From her push on `h2` also starts at `h1`, as the review does.
    const first: ConvEvent = {
      id: 'P1',
      kind: 'push',
      prKey: theirs.key,
      at: '2025-12-31T09:00:00Z',
      actor: anna,
      commit: 'h1',
    }
    world.github.updatePullRequest(theirs.key, {}, [first])
    const app = await boot(world)
    const summary = await summaryOn(app, 1)
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const startingPoint = useStartingPoint()
    expect(startingPoint.point.value).toMatchObject({ kind: 'review', head: 'h1' })

    const kinds: string[] = []
    watch(summary.changes, changes => kinds.push(changes?.kind ?? 'none'), { flush: 'sync' })
    startingPoint.pick({ kind: 'push', key: 'push:h2' })
    await app.settle()

    expect(startingPoint.point.value).toMatchObject({ kind: 'push', head: 'h1' })
    expect(kinds).toEqual(['loading', 'ready'])
  })

  it("a push's compare that failed is asked again when the menu opens again, and one that loaded isn't", async () => {
    const { world, theirs } = await reviewedThenPushed()
    const first: ConvEvent = {
      id: 'P1',
      kind: 'push',
      prKey: theirs.key,
      at: '2025-12-31T09:00:00Z',
      actor: anna,
      commit: 'h1',
    }
    world.github.updatePullRequest(theirs.key, {}, [first])
    const app = await boot(world)
    await app.openPr(1)
    const { usePushChanges } = await import('~/composables/usePrSummary')
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const menuOpen = ref(false)
    const pushChanges = usePushChanges(useStartingPoint().pushes, menuOpen)
    await app.settle()

    // Fetching push h2's heads times out, the menu's only push past the one that made the branch.
    world.git.failFetch('timed out')
    menuOpen.value = true
    await app.settle()
    expect(pushChanges.value.get('push:h2')?.kind).toBe('failed')
    menuOpen.value = false
    await app.settle()

    menuOpen.value = true
    await app.settle()
    expect(pushChanges.value.get('push:h2')?.kind).toBe('ready')
    const diffs = world.git.calls('diff')

    menuOpen.value = false
    await app.settle()
    menuOpen.value = true
    await app.settle()
    expect(world.git.calls('diff')).toBe(diffs)
    expect(world.git.fetches).toEqual([
      ['h1', 'h2'],
      ['h1', 'h2'],
    ])
  })

  it("opening the menu again while a push's compares are still loading doesn't ask for them again", async () => {
    const { world, theirs } = await reviewedThenPushed()
    const first: ConvEvent = {
      id: 'P1',
      kind: 'push',
      prKey: theirs.key,
      at: '2025-12-31T09:00:00Z',
      actor: anna,
      commit: 'h1',
    }
    world.github.updatePullRequest(theirs.key, {}, [first])
    const app = await boot(world)
    await app.openPr(1)
    const { usePushChanges } = await import('~/composables/usePrSummary')
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const menuOpen = ref(false)
    const pushChanges = usePushChanges(useStartingPoint().pushes, menuOpen)
    await app.settle()

    const release = world.git.holdFetch()
    menuOpen.value = true
    await app.settle()
    menuOpen.value = false
    await app.settle()
    menuOpen.value = true
    await app.settle()
    expect(world.git.fetches).toHaveLength(1)

    release()
    await app.settle()
    expect(pushChanges.value.get('push:h2')?.kind).toBe('ready')
    expect(world.git.fetches).toHaveLength(1)
    expect(world.git.calls('diff')).toBe(2)
  })

  it('opening a PR with the Files tab hidden reads the seen marks without git work or GitHub writes', async () => {
    const world = createWorld()
    const theirs = pr(1, { author: anna })
    const file = fileChange('a.ts')
    world.github.seed(snapshot(theirs))
    world.github.setFiles(theirs.key, [file, fileChange('b.ts')])
    world.git.setBranch(CHECKOUT, theirs.headRef, { tip: 'l1', mergeBase: 'm1', files: [file] })
    await addRepoToDb(world, 'o/r')
    // Marked here on content GitHub now has, which the Files tab's own load would hand to GitHub.
    await new SqliteStore(world.db).setFileSeen(theirs.key, 'a.ts', contentKey(file))

    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    const summary = await summaryOn(app, 1)

    expect(app.prTab()).toBe('conversation')
    expect([...summary.seenPaths.value]).toEqual(['a.ts'])
    expect(world.git.calls('localPr')).toBe(0)
    expect(world.git.calls('diff')).toBe(0)
    expect(world.github.writes).toEqual([])
  })
})
