import { watch } from 'vue'
import { describe, expect, it } from 'vitest'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { choiceKey } from '@core/domain/startingPoint'
import type { Actor, ConvEvent, PullRequest } from '@core/domain/types'
import { changedSince } from '@core/views/filesSince'
import { boot } from './harness/driver'
import { CHECKOUT, checkoutWith, reviewedPr } from './harness/reviewedPr'
import { addRepoToDb, addSeenHeadsToDb, addSnapshotToDb, createWorld } from './harness/world'

/** A review of the viewer's, made on the PR's first head. */
const reviewOf = (pullRequest: PullRequest, reviewState: ConvEvent['reviewState']): ConvEvent => ({
  id: 'R1',
  kind: 'review',
  prKey: pullRequest.key,
  at: '2025-12-31T10:00:00Z',
  actor: me,
  body: 'Some thoughts',
  reviewState,
  commit: 'h-reviewed',
})

async function openWith(pullRequest: PullRequest, events: ConvEvent[]) {
  const world = createWorld()
  world.github.seed(snapshot(pullRequest, { events }))
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.openPr(pullRequest.number)
  // After boot, so it's the booted app's own module.
  const { useStartingPoint } = await import('~/composables/useStartingPoint')
  return { app, startingPoint: useStartingPoint() }
}

const kindsOf = (options: { choice: { kind: string } }[]) => options.map(o => o.choice.kind)

describe('the starting point', () => {
  it('offers Since your review on a PR the viewer reviewed', async () => {
    const theirs = pr(1, { author: anna })
    const { startingPoint } = await openWith(theirs, [reviewOf(theirs, 'APPROVED')])

    expect(kindsOf(startingPoint.options.value)).toEqual(['all', 'review'])
  })

  it('re-reads a PR saved before base changes were read once on opening, so Since your review shows', async () => {
    const theirs = pr(1, { author: anna })
    const review = reviewOf(theirs, 'APPROVED')
    const world = createWorld()
    world.github.seed(snapshot(theirs, { events: [review] }))
    // Saved before reviews kept their commit and base changes were read, and GitHub's `updatedAt` hasn't moved since.
    await addSnapshotToDb(world, snapshot(theirs, { events: [{ ...review, commit: undefined }] }))
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    const readsBefore = world.github.calls('fetchPulls')

    await app.openPr(1)
    const { useStartingPoint } = await import('~/composables/useStartingPoint')

    expect(world.github.calls('fetchPulls')).toBe(readsBefore + 1)
    expect(kindsOf(useStartingPoint().options.value)).toEqual(['all', 'review'])

    await app.select('inbox')
    await app.openPr(1)

    expect(world.github.calls('fetchPulls')).toBe(readsBefore + 1)
  })

  it("doesn't offer Since your review on the viewer's own PR, where a comment isn't a review", async () => {
    const mine = pr(1, { author: me })
    const { startingPoint } = await openWith(mine, [reviewOf(mine, 'COMMENTED')])

    expect(kindsOf(startingPoint.options.value)).toEqual(['all'])
  })

  it('records a look on arriving, and offers Since you looked after a new head', async () => {
    const first = pr(1, { author: me, headOid: 'h-first' })
    const { app, startingPoint } = await openWith(first, [])

    expect(app.arrivedAt()).toBeNull()
    expect(kindsOf(startingPoint.options.value)).toEqual(['all'])

    app.world.github.seed(snapshot({ ...first, headOid: 'h-second', updatedAt: '2026-01-01T00:00:00Z' }))
    const restarted = await app.restart()
    await restarted.select('inbox')
    await restarted.openPr(1)
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const again = useStartingPoint()

    expect(kindsOf(again.options.value)).toEqual(['all', 'looked'])
    await restarted.pickStartingPoint({ kind: 'looked' })
    expect(again.point.value).toMatchObject({ kind: 'looked', head: 'h-first' })
  })

  it('picking another reviewer’s review filters from the head it was made on', async () => {
    const world = createWorld()
    const theirs = pr(1, { author: anna, headOid: 'h2' })
    const linus: Actor = { login: 'linus', kind: 'user' }
    const linussReview: ConvEvent = { ...reviewOf(theirs, 'APPROVED'), actor: linus, commit: 'h1' }
    world.github.seed(snapshot(theirs, { events: [linussReview] }))
    // h1 changes a.ts and c.ts, and h2 changes a.ts again and adds b.ts.
    await checkoutWith(world, ['h1', 'h2'], { h1: [fileChange('c.ts')], h2: [fileChange('b.ts'), fileChange('c.ts')] })
    const app = await boot(world)
    await app.openPr(1)
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const { summaryChanges } = await import('~/composables/usePrSummary')

    expect(useStartingPoint().options.value.map(option => choiceKey(option.choice))).toEqual(['all', 'review:linus'])

    await app.pickStartingPoint({ kind: 'review', login: 'linus' })

    expect(useStartingPoint().point.value).toMatchObject({ kind: 'review', head: 'h1' })
    expect([...(changedSince(summaryChanges.value) ?? [])].sort()).toEqual(['a.ts', 'b.ts'])
  })
})

/** anna's PR 1, which the viewer reviewed on h1 and she pushed h2 to since. */
async function reviewedAndPushed() {
  const world = createWorld()
  const { thread, seeded } = reviewedPr(1, 'h1', 'h2')
  world.github.seed(seeded)
  await checkoutWith(world, ['h1', 'h2', 'h3'])
  return { world, thread, app: await boot(world) }
}

describe('a pick per visit', () => {
  it('arriving starts on all changes, even on a pr you reviewed', async () => {
    const { app } = await reviewedAndPushed()

    await app.openPr(1)

    expect(app.startingPoint()).toEqual({ kind: 'all' })
  })

  it('a pick lasts while switching tabs and threads', async () => {
    const { app, thread } = await reviewedAndPushed()
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })

    await app.showTab('files')
    await app.showTab('conversation')
    await app.openThread(thread.key)

    expect(app.startingPoint()).toEqual({ kind: 'review', login: 'me' })
  })

  it('selecting the pr already on screen keeps the pick', async () => {
    const { app } = await reviewedAndPushed()
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })

    await app.openPr(1)

    expect(app.startingPoint()).toEqual({ kind: 'review', login: 'me' })
  })

  it('leaving and coming back starts on all changes', async () => {
    const { app } = await reviewedAndPushed()
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })

    await app.select('inbox')
    await app.openPr(1)

    expect(app.startingPoint()).toEqual({ kind: 'all' })
  })

  it('a push synced in keeps the pick', async () => {
    const { app } = await reviewedAndPushed()
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })

    app.world.github.push('o/r#1', 'h3')
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.startingPoint()).toEqual({ kind: 'review', login: 'me' })
  })
})

function withPr(head: string) {
  const world = createWorld()
  world.github.seed(snapshot(pr(1, { author: me, headOid: head })))
  return world
}

/** Booted, with PR 1 not yet opened. */
async function booted(world = withPr('h1')) {
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  const { seenHeads } = await import('~/composables/workspace/state')

  return { app, lastSeen: () => seenHeads.value['o/r#1']?.last.head ?? null }
}

/** Seen on h0, then h1; PR 1 is now on h2, so arriving makes it "since h1". */
async function seenTwiceWorld() {
  const world = withPr('h2')
  await addSeenHeadsToDb(world, 'o/r#1', {
    last: { head: 'h1', at: '2025-12-31T11:00:00Z' },
    before: { head: 'h0', at: '2025-12-31T10:00:00Z' },
  })
  const unchanged = [fileChange('a.ts')]
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h0: ['base'], h1: ['base'], h2: ['base'] },
    diffs: { 'base..h1': unchanged, 'base..h2': unchanged },
    unfetched: ['h0', 'h1', 'h2'],
  })
  return world
}

describe('looking', () => {
  it('arriving on the conversation records a look', async () => {
    const { app, lastSeen } = await booted()

    await app.openPr(1)

    expect(lastSeen()).toBe('h1')
    expect(app.arrivedAt()).toBeNull()
  })

  it('arriving on the files tab records a look, once', async () => {
    const { app, lastSeen } = await booted()

    await app.openFiles(1)
    // A push synced in while the PR is shown stays new.
    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(lastSeen()).toBe('h1')
    expect(app.arrivedAt()).toBeNull()
  })

  it('a sync that brings a new head while the PR is on screen records nothing', async () => {
    const { app, lastSeen } = await booted()
    await app.openPr(1)

    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.place().prKey).toBe('o/r#1')
    expect(lastSeen()).toBe('h1')
  })

  it('records the new head once the viewer comes to the PR again', async () => {
    const { app, lastSeen } = await booted()
    await app.openPr(1)
    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.select('inbox')
    await app.openPr(1)

    expect(lastSeen()).toBe('h2')
  })

  it('back and forward record nothing', async () => {
    const { app, lastSeen } = await booted()
    await app.openPr(1)
    await app.select('inbox')
    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.back()
    expect(app.place().prKey).toBe('o/r#1')
    await app.forward()
    await app.back()

    expect(lastSeen()).toBe('h1')
  })

  it('compares from the pair its look shifted, from the first compare on', async () => {
    const world = await seenTwiceWorld()
    const { app, lastSeen } = await booted(world)
    await app.setCheckout('o/r', CHECKOUT)

    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'looked' })

    expect(lastSeen()).toBe('h2')
    expect(world.git.fetches.flat()).not.toContain('h0')
    expect(world.git.calls('diff')).toBe(2)
  })
})

/** The viewer's own PR 1, last seen on h1, which `actor` pushed h2 to since. The viewer's first push made h1. */
async function ownPrPushedBy(actor: Actor, world = createWorld()) {
  const mine = pr(1, { author: me, headOid: 'h2' })
  const pushOf = (commit: string, by: Actor, at: string): ConvEvent => ({
    id: `P-${commit}`,
    kind: 'push',
    prKey: mine.key,
    at,
    actor: by,
    commit,
  })
  world.github.seed(
    snapshot(mine, {
      events: [pushOf('h1', me, '2025-12-31T09:00:00Z'), pushOf('h2', actor, '2025-12-31T11:00:00Z')],
    }),
  )
  await addSeenHeadsToDb(world, mine.key, { last: { head: 'h1', at: '2025-12-31T10:00:00Z' }, before: null })
  await checkoutWith(world, ['h1', 'h2', 'h3'])
  return { world, app: await boot(world) }
}

describe('the pill', () => {
  it('arriving on a pr anna pushed to after your review shows the pill', async () => {
    const { world, app } = await reviewedAndPushed()
    const release = world.git.holdFetch()

    await app.openPr(1)
    // Not until the comparison is in, so its number never jumps.
    expect(app.pill()).toBeNull()

    release()
    await app.settle()
    // A push alone doesn't ask for another look, so it's not the viewer's turn.
    expect(app.pill()).toEqual({ label: '1 push since your review', color: 'neutral' })
    expect(app.startingPoint()).toEqual({ kind: 'all' })
  })

  it('taking the pill filters both tabs', async () => {
    const world = createWorld()
    const { theirs, seeded } = reviewedPr(1, 'h1', 'h2')
    // anna's T2 on b.ts, which no push touched since the review.
    const quiet = codeThread(theirs, 'T2', { path: 'b.ts', originalRange: { start: 1, end: 1 } })
    const asked = { ...comment(quiet.key, theirs.key, anna, '2025-12-31T09:00:00Z'), commit: 'h1' }
    world.github.seed({ ...seeded, threads: [...seeded.threads, quiet], events: [...seeded.events, asked] })
    world.github.setFiles(theirs.key, [fileChange('a.ts'), fileChange('b.ts')])
    await checkoutWith(world, ['h1', 'h2'])
    const app = await boot(world)
    await app.openPr(1)
    expect(app.tabCounts()).toEqual({ conversation: 2, files: '0/2' })

    await app.takePill()

    expect(app.startingPoint()).toEqual({ kind: 'review', login: 'me' })
    expect(app.tabCounts()).toEqual({ conversation: 1, files: '0/1' })
    expect(app.conversationTab().quiet).toEqual([quiet.key])
  })

  it('taking the pill shows its answer at once', async () => {
    const { world, app } = await reviewedAndPushed()
    await app.openPr(1)
    const { summaryChanges } = await import('~/composables/usePrSummary')
    const shown: string[] = []
    watch(summaryChanges, changes => shown.push(changes?.kind ?? 'none'), { flush: 'sync' })
    const diffs = world.git.calls('diff')

    await app.takePill()

    expect(app.startingPoint()).toEqual({ kind: 'review', login: 'me' })
    expect(shown).toEqual(['ready'])
    expect(world.git.calls('diff')).toBe(diffs)
  })

  it('the pill hides while a reference is picked, and comes back on all changes', async () => {
    const { app } = await reviewedAndPushed()
    await app.openPr(1)
    const offered = app.pill()

    await app.pickStartingPoint({ kind: 'review', login: 'me' })
    expect(app.pill()).toBeNull()

    await app.pickStartingPoint({ kind: 'all' })
    expect(app.pill()).toEqual(offered)
  })

  it('a pr you pushed once shows no pill', async () => {
    const { app } = await ownPrPushedBy(me)

    await app.openPr(1)

    expect(app.pill()).toBeNull()
  })

  it('a since you looked pill shows only on the visit that moved the heads', async () => {
    const { app } = await ownPrPushedBy(anna)

    await app.openPr(1)
    expect(app.pill()?.label).toBe('1 push since you looked')

    await app.select('inbox')
    await app.openPr(1)
    expect(app.pill()).toBeNull()
  })

  it('back to a pr records no look and offers no since you looked', async () => {
    const world = createWorld()
    world.github.seed(snapshot(pr(2, { author: me })))
    const { app } = await ownPrPushedBy(anna, world)
    const { seenHeads } = await import('~/composables/workspace/state')
    await app.openPr(1)
    await app.openPr(2)
    app.world.github.push('o/r#1', 'h3')
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.back()

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(seenHeads.value['o/r#1']?.last.head).toBe('h2')
    expect(app.startingPoint()).toEqual({ kind: 'all' })
    expect(app.pill()).toBeNull()
  })

  it('a gone suggested head shows no pill', async () => {
    const world = createWorld()
    world.github.seed(reviewedPr(1, 'h1', 'h2').seeded)
    await checkoutWith(world, ['h1', 'h2'])
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h2: ['base'] },
      diffs: { 'base..h2': [fileChange('a.ts')] },
      gone: ['h1'],
    })
    const app = await boot(world)

    await app.openPr(1)
    const { goneHeads } = await import('~/composables/workspace/state')

    expect(goneHeads.value.has('h1')).toBe(true)
    expect(app.pill()).toBeNull()
  })
})
