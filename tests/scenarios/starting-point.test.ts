import { describe, expect, it } from 'vitest'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { anna, fileChange, me, pr, snapshot } from '@core/testing/builders'
import type { ConvEvent, PullRequest } from '@core/domain/types'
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

    expect(startingPoint.review.value).toBeNull()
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
})

describe('a pick per visit', () => {
  async function reviewedAndPushed() {
    const world = createWorld()
    const { thread, seeded } = reviewedPr(1, 'h1', 'h2')
    world.github.seed(seeded)
    await checkoutWith(world, ['h1', 'h2', 'h3'])
    return { world, thread, app: await boot(world) }
  }

  it('arriving starts on all changes, even on a pr you reviewed', async () => {
    const { app } = await reviewedAndPushed()

    await app.openPr(1)

    expect(app.startingPoint()).toEqual({ kind: 'all' })
  })

  it('a pick lasts while switching tabs and threads', async () => {
    const { app, thread } = await reviewedAndPushed()
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review' })

    await app.showTab('files')
    await app.showTab('conversation')
    await app.openThread(thread.key)

    expect(app.startingPoint()).toEqual({ kind: 'review' })
  })

  it('leaving and coming back starts on all changes', async () => {
    const { app } = await reviewedAndPushed()
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review' })

    await app.select('inbox')
    await app.openPr(1)

    expect(app.startingPoint()).toEqual({ kind: 'all' })
  })

  it('a push synced in keeps the pick', async () => {
    const { app } = await reviewedAndPushed()
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review' })

    app.world.github.push('o/r#1', 'h3')
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.startingPoint()).toEqual({ kind: 'review' })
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
