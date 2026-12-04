import { describe, expect, it } from 'vitest'
import { anna, me, pr, snapshot } from '@core/testing/builders'
import type { ConvEvent, PullRequest } from '@core/domain/types'
import { boot } from './harness/driver'
import { addRepoToDb, addSnapshotToDb, createWorld } from './harness/world'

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
    expect(startingPoint.choice.value).toEqual({ kind: 'review' })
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
    expect(useStartingPoint().choice.value).toEqual({ kind: 'review' })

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

  it('records a look once on arriving, and offers Since you looked after a new head', async () => {
    const first = pr(1, { author: me, headOid: 'h-first' })
    const { app, startingPoint } = await openWith(first, [])

    startingPoint.recordLook()
    await app.settle()
    expect(app.arrivedAt()).toBeNull()
    expect(kindsOf(startingPoint.options.value)).toEqual(['all'])

    app.world.github.seed(snapshot({ ...first, headOid: 'h-second', updatedAt: '2026-01-01T00:00:00Z' }))
    const restarted = await app.restart()
    await restarted.select('inbox')
    await restarted.openPr(1)
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const again = useStartingPoint()
    again.recordLook()

    expect(kindsOf(again.options.value)).toEqual(['all', 'looked'])
    expect(again.point.value).toMatchObject({ kind: 'looked', head: 'h-first' })
  })
})
