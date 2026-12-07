import { ref, watch } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { SqliteStore } from '@adapters/store/sqliteStore'
import { contentKey } from '@core/domain/prFiles'
import type { ConvEvent } from '@core/domain/types'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { pushCompares, reviewCompares } from '@core/views/startingPointMenu'
import { anna, comment, fileChange, pr, snapshot } from '@core/testing/builders'
import { boot, SAVE_DELAY_MS } from './harness/driver'
import { CHECKOUT, checkoutWith, reviewedPr } from './harness/reviewedPr'
import { addRepoToDb, createWorld } from './harness/world'

/** PR 1, reviewed on `h1`, then pushed to `h2`. */
async function reviewedThenPushed() {
  const world = createWorld()
  const { theirs, thread, seeded } = reviewedPr(1, 'h1', 'h2')
  world.github.seed(seeded)
  await checkoutWith(world, ['h1', 'h2'])

  return { world, theirs, thread }
}

/**
 * anna's PR 1, whose first push made `h1` and second `h2`. The viewer hasn't reviewed it, so arriving
 * suggests nothing to compare, and only the push menu compares.
 */
async function pushedTwiceUnreviewed() {
  const world = createWorld()
  const { theirs, seeded } = reviewedPr(1, 'h1', 'h2')
  const first: ConvEvent = {
    id: 'P1',
    kind: 'push',
    prKey: theirs.key,
    at: '2025-12-31T09:00:00Z',
    actor: anna,
    commit: 'h1',
  }
  world.github.seed({ ...seeded, events: [first, ...seeded.events.filter(event => event.kind !== 'review')] })
  await checkoutWith(world, ['h1', 'h2'])

  return world
}

async function summaryOn(app: Awaited<ReturnType<typeof boot>>, number: number) {
  await app.openPr(number)
  await app.pickStartingPoint({ kind: 'review', login: 'me' })
  // After boot, so it's the booted app's own module.
  const { usePrSummary } = await import('~/composables/usePrSummary')
  const summary = usePrSummary()
  await app.settle()
  return summary
}

const changedThreads = (changes: { kind: string; changes?: { threads: readonly string[] } } | null) =>
  changes?.kind === 'ready' ? changes.changes?.threads : null

describe('the summary of what changed', () => {
  it('the card and the files tab share one answer', async () => {
    const { world } = await reviewedThenPushed()
    const app = await boot(world)
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })
    const { usePrSummary } = await import('~/composables/usePrSummary')

    const card = usePrSummary()
    const files = usePrSummary()
    await app.settle()

    expect(card.changes.value?.kind).toBe('ready')
    expect(files.changes.value).toBe(card.changes.value)
    // Since the review on h1: one diff for each side.
    expect(world.git.calls('diff')).toBe(2)
  })

  it('arriving compares since the suggested review, while the PR still shows all changes', async () => {
    const { world } = await reviewedThenPushed()
    const app = await boot(world)

    await app.openPr(1)
    const { summaryChanges, suggestionChanges } = await import('~/composables/usePrSummary')

    expect(app.startingPoint()).toEqual({ kind: 'all' })
    expect(summaryChanges.value).toBeNull()
    expect(suggestionChanges.value?.kind).toBe('ready')
    expect(world.git.calls('diff')).toBe(2)
  })

  it('a thread opened from the inbox compares nothing', async () => {
    const { world, thread } = await reviewedThenPushed()
    const app = await boot(world)
    await app.select('inbox')
    await app.openThread(thread.key)
    const { usePrSummary } = await import('~/composables/usePrSummary')

    const summary = usePrSummary()
    await app.settle()

    expect(app.place()).toMatchObject({ kind: 'folder', threadKey: thread.key })
    expect(summary.changes.value).toBeNull()
    expect(world.git.fetches).toEqual([])
    expect(world.git.calls('diff')).toBe(0)
  })

  it('an answer is shown only for the PR and point it answered', async () => {
    const world = createWorld()
    world.github.seed(reviewedPr(1, 'h1', 'h2').seeded, reviewedPr(2, 'k1', 'k2').seeded)
    await checkoutWith(world, ['h1', 'h2', 'k1', 'k2'])
    const app = await boot(world)
    await summaryOn(app, 1)
    const { summaryChanges } = await import('~/composables/usePrSummary')
    const answered = summaryChanges.value
    expect(answered?.kind).toBe('ready')

    const shown: unknown[] = []
    watch(summaryChanges, changes => shown.push(changes), { flush: 'sync' })
    const release = world.git.holdFetch()
    await app.openPr(2)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })

    expect(summaryChanges.value).toEqual({ kind: 'loading' })

    release()
    await app.settle()
    expect(summaryChanges.value?.kind).toBe('ready')
    expect(shown).not.toContain(answered)
  })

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
    // Arriving compares since the review the pill would offer. Picking it would ask again.
    await app.openPr(1)
    const { suggestionChanges } = await import('~/composables/usePrSummary')
    const { goneHeads } = await import('~/composables/workspace/state')

    const changes = suggestionChanges.value
    expect(changes?.kind).toBe('failed')
    expect(changes?.kind === 'failed' ? changes.reason : '').toContain('Could not resolve host')
    expect(goneHeads.value.size).toBe(0)
  })

  it('a compare that failed on arriving is asked again when its reference is picked', async () => {
    const { world } = await reviewedThenPushed()
    world.git.failFetch('Could not resolve host')
    const app = await boot(world)
    await app.openPr(1)
    const { summaryChanges, suggestionChanges } = await import('~/composables/usePrSummary')
    expect(suggestionChanges.value?.kind).toBe('failed')

    const shown: string[] = []
    watch(summaryChanges, changes => shown.push(changes?.kind ?? 'none'), { flush: 'sync' })
    const release = world.git.holdFetch()
    await app.pickStartingPoint({ kind: 'review', login: 'me' })
    expect(summaryChanges.value).toEqual({ kind: 'loading' })

    release()
    await app.settle()
    expect(shown).toEqual(['loading', 'ready'])
    expect(world.git.fetches).toHaveLength(2)
  })

  it('a compare that throws says it couldn’t compare, instead of loading for good', async () => {
    const { world, theirs } = await reviewedThenPushed()
    // anna's first push made `h1`, so the menu lists her push on `h2`.
    const first: ConvEvent = {
      id: 'P1',
      kind: 'push',
      prKey: theirs.key,
      at: '2025-12-31T09:00:00Z',
      actor: anna,
      commit: 'h1',
    }
    world.github.updatePullRequest(theirs.key, {}, [first])
    // A bug past the git reads, which `loadChangesSince` doesn't turn into an answer itself.
    vi.doMock('@core/views/changesSince', async (original: () => Promise<object>) => ({
      ...(await original()),
      loadChangesSince: () => Promise.reject(new Error('Cannot read properties of undefined')),
    }))

    try {
      const app = await boot(world)
      const summary = await summaryOn(app, 1)
      const { useMenuChanges } = await import('~/composables/usePrSummary')
      const { useStartingPoint } = await import('~/composables/useStartingPoint')
      const { pushes } = useStartingPoint()
      const pushChanges = useMenuChanges(() => pushCompares(pushes.value), true)
      await app.settle()

      const failed = { kind: 'failed', reason: 'Cannot read properties of undefined' }
      expect(summary.changes.value).toEqual(failed)
      expect(pushChanges.value.get('push:h2')).toEqual(failed)
    } finally {
      vi.doUnmock('@core/views/changesSince')
    }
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
    const world = await pushedTwiceUnreviewed()
    const app = await boot(world)
    await app.openPr(1)
    const { useMenuChanges } = await import('~/composables/usePrSummary')
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const menuOpen = ref(false)
    const { pushes } = useStartingPoint()
    const pushChanges = useMenuChanges(() => pushCompares(pushes.value), menuOpen)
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

  it('opening the menu compares since each review, keyed by its reviewer', async () => {
    const world = createWorld()
    world.github.seed(reviewedPr(1, 'h1', 'h2').seeded)
    // Since the viewer's review on h1, h2 rewrote a.ts and added b.ts.
    await checkoutWith(world, ['h1', 'h2'], { h2: [fileChange('b.ts')] })
    const app = await boot(world)
    await app.openPr(1)
    const { useMenuChanges } = await import('~/composables/usePrSummary')
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const { options } = useStartingPoint()
    const reviews = () => options.value.flatMap(option => (option.section === 'reviews' ? [option.review] : []))
    const menuOpen = ref(false)
    const menuChanges = useMenuChanges(
      () => reviewCompares(reviews(), { head: 'h2', at: '2026-01-01T00:00:00Z' }),
      menuOpen,
    )
    await app.settle()
    expect(menuChanges.value.size).toBe(0)

    menuOpen.value = true
    await app.settle()

    const sinceReview = menuChanges.value.get('review:me')
    expect(sinceReview?.kind === 'ready' && [...sinceReview.changes.files].sort()).toEqual(['a.ts', 'b.ts'])
  })

  it("opening the menu again while a push's compares are still loading doesn't ask for them again", async () => {
    const world = await pushedTwiceUnreviewed()
    const app = await boot(world)
    await app.openPr(1)
    const { useMenuChanges } = await import('~/composables/usePrSummary')
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const menuOpen = ref(false)
    const { pushes } = useStartingPoint()
    const pushChanges = useMenuChanges(() => pushCompares(pushes.value), menuOpen)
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
    await summaryOn(app, 1)
    const { summarySeenPaths } = await import('~/composables/usePrSummary')

    expect(app.prTab()).toBe('conversation')
    expect([...summarySeenPaths.value]).toEqual(['a.ts'])
    expect(world.git.calls('localPr')).toBe(0)
    expect(world.git.calls('diff')).toBe(0)
    expect(world.github.writes).toEqual([])
  })
})

describe('opening a draft on a file unchanged since the review', () => {
  it('lists and selects that file, though the others come first', async () => {
    const { world } = await reviewedThenPushed()
    world.github.setFiles('o/r#1', [fileChange('a.ts'), fileChange('b.ts')])
    const app = await boot(world)
    await app.openFiles(1)
    const key = await app.startComment('b.ts', { subject: 'file' })
    app.typeComment(key, 'Split this file?')
    await app.passTime(SAVE_DELAY_MS)
    await summaryOn(app, 1)
    await app.select('drafts')

    await app.openDraft(key)
    await app.settle()

    expect(app.files().map(file => file.path)).toContain('b.ts')
    expect(app.selectedFile()).toBe('b.ts')
  })
})

describe('a file picked while the comparison loads', () => {
  it('opens the unchanged group on its head, and a new push folds it again', async () => {
    const world = createWorld()
    const { theirs, seeded } = reviewedPr(1, 'h1', 'h2')
    world.github.seed(seeded)
    world.github.setFiles(theirs.key, [fileChange('a.ts'), fileChange('b.ts')])
    await checkoutWith(world, ['h1', 'h2', 'h3'])
    const app = await boot(world)
    const release = world.git.holdFetch()
    await app.openFiles(1)
    const { usePrFiles } = await import('~/composables/usePrFiles')
    usePrFiles().select('b.ts')
    await summaryOn(app, 1)

    release()
    await app.settle()
    expect(app.files().map(file => file.path)).toEqual(['a.ts', 'b.ts'])
    expect(app.selectedFile()).toBe('b.ts')

    // anna pushes h3, which leaves b.ts alone too.
    const push: ConvEvent = {
      id: 'P1-h3',
      kind: 'push',
      prKey: theirs.key,
      at: '2026-01-01T00:00:05Z',
      actor: anna,
      commit: 'h3',
    }
    world.github.updatePullRequest(theirs.key, { headOid: 'h3', updatedAt: '2026-01-01T00:00:05Z' }, [push])
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(app.files().map(file => file.path)).toEqual(['a.ts'])
    expect(app.selectedFile()).toBe('a.ts')
  })
})
