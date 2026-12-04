import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '../testing/builders'
import type { PrPush } from './prPushes'
import {
  defaultChoice,
  latestReview,
  lookAt,
  startingPointOf,
  type SeenHeads,
  type StartingPointContext,
} from './startingPoint'
import type { ConvEvent, PullSnapshot } from './types'

const viewer = { login: 'me', teams: [] }

const T1 = '2026-12-01T10:00:00Z'
const T2 = '2026-12-01T11:00:00Z'
const T3 = '2026-12-01T12:00:00Z'

const theirs = pr(1)
const mine = pr(1, { author: me })

const review = (id: string, at: string, extra: Partial<ConvEvent> = {}): ConvEvent => ({
  id,
  kind: 'review',
  prKey: theirs.key,
  at,
  actor: me,
  body: 'Looks good',
  reviewState: 'APPROVED',
  commit: `h-${id}`,
  ...extra,
})

const bodiless = (id: string, at: string) => review(id, at, { body: '', reviewState: 'COMMENTED' })

const inReview = (event: ConvEvent, reviewId: string): ConvEvent => ({ ...event, reviewId })

const push = (after: string, at: string, before: string | null): PrPush => ({
  key: `push:${after}`,
  before,
  after,
  at,
  approx: false,
  actor: null,
  forced: false,
})

const seenTwice: SeenHeads = { last: { head: 'h2', at: T2 }, before: { head: 'h1', at: T1 } }
const seenOnce: SeenHeads = { last: { head: 'h1', at: T1 }, before: null }

const context = (s: PullSnapshot, extra: Partial<StartingPointContext> = {}): StartingPointContext => ({
  s,
  viewer,
  seen: null,
  pushes: [],
  ...extra,
})

describe('lookAt', () => {
  it('the first look has nothing before it', () => {
    expect(lookAt(null, 'h1', T1)).toEqual({ last: { head: 'h1', at: T1 }, before: null })
  })

  it('looking at the same head changes nothing', () => {
    expect(lookAt(seenTwice, 'h2', T3)).toBe(seenTwice)
  })

  it('a new head shifts both by one', () => {
    expect(lookAt(seenTwice, 'h3', T3)).toEqual({ last: { head: 'h3', at: T3 }, before: { head: 'h2', at: T2 } })
  })
})

describe('latestReview', () => {
  it('takes the latest review with a commit', () => {
    const later = review('r2', T2)
    const s = snapshot(theirs, { events: [review('r1', T1), later] })

    expect(latestReview(s, viewer)).toBe(later)
  })

  it("a review that only wraps a reply doesn't count", () => {
    const thread = codeThread(theirs, 't1')
    const earlier = review('r1', T1)
    const s = snapshot(theirs, {
      threads: [thread],
      events: [
        earlier,
        comment(thread.key, theirs.key, anna, T1),
        bodiless('r2', T2),
        inReview(comment(thread.key, theirs.key, me, T2), 'r2'),
      ],
    })

    expect(latestReview(s, viewer)).toBe(earlier)
  })

  it('a lone new comment counts', () => {
    const thread = codeThread(theirs, 't1')
    const lone = bodiless('r2', T2)
    const s = snapshot(theirs, {
      threads: [thread],
      events: [review('r1', T1), lone, inReview(comment(thread.key, theirs.key, me, T2), 'r2')],
    })

    expect(latestReview(s, viewer)).toBe(lone)
  })

  it('a dismissed review counts', () => {
    const dismissed = review('r2', T2, { reviewState: 'DISMISSED' })
    const s = snapshot(theirs, { events: [review('r1', T1), dismissed] })

    expect(latestReview(s, viewer)).toBe(dismissed)
  })

  it("pending reviews don't count", () => {
    const s = snapshot(theirs, { events: [review('r1', T1, { pending: true })] })

    expect(latestReview(s, viewer)).toBeNull()
  })

  it("a review without its commit doesn't count", () => {
    const s = snapshot(theirs, { events: [review('r1', T1, { commit: undefined })] })

    expect(latestReview(s, viewer)).toBeNull()
  })

  it("others' reviews don't count", () => {
    const s = snapshot(theirs, { events: [review('r1', T1, { actor: anna })] })

    expect(latestReview(s, viewer)).toBeNull()
  })
})

describe('defaultChoice', () => {
  const reviewed = snapshot(theirs, { events: [review('r1', T1)] })

  it("someone else's PR starts from your review", () => {
    expect(defaultChoice(context(reviewed, { seen: seenTwice }))).toEqual({ kind: 'review' })
  })

  it("someone else's PR you didn't review starts from when you looked", () => {
    expect(defaultChoice(context(snapshot(theirs), { seen: seenTwice }))).toEqual({ kind: 'looked' })
  })

  it("someone else's PR you neither reviewed nor looked at shows all changes", () => {
    expect(defaultChoice(context(snapshot(theirs), { seen: seenOnce }))).toEqual({ kind: 'all' })
  })

  it('your own PR starts from when you looked, even with a review on record', () => {
    const s = snapshot(mine, { events: [review('r1', T1)] })

    expect(defaultChoice(context(s, { seen: seenTwice }))).toEqual({ kind: 'looked' })
  })

  it('your own PR seen only once shows all changes', () => {
    expect(defaultChoice(context(snapshot(mine), { seen: seenOnce }))).toEqual({ kind: 'all' })
  })
})

describe('startingPointOf', () => {
  const pushes = [push('h1', T1, null), push('h2', T2, 'h1'), push('h3', T3, 'h2')]

  it('since your review starts at the head it was made on', () => {
    const s = snapshot(theirs, { events: [review('r1', T1)] })

    expect(startingPointOf({ kind: 'review' }, context(s))).toEqual({ kind: 'review', head: 'h-r1', at: T1 })
  })

  it("since your review isn't there without a review", () => {
    expect(startingPointOf({ kind: 'review' }, context(snapshot(theirs)))).toBeNull()
  })

  it('since you looked starts at the head seen before the last', () => {
    expect(startingPointOf({ kind: 'looked' }, context(snapshot(theirs), { seen: seenTwice }))).toEqual({
      kind: 'looked',
      head: 'h1',
      at: T1,
    })
  })

  it("since you looked isn't there without a head before the last", () => {
    expect(startingPointOf({ kind: 'looked' }, context(snapshot(theirs), { seen: seenOnce }))).toBeNull()
  })

  it('a push starts at the head it replaced, when the previous push made it', () => {
    const point = startingPointOf({ kind: 'push', key: 'push:h3' }, context(snapshot(theirs), { pushes }))

    expect(point).toEqual({ kind: 'push', head: 'h2', at: T2 })
  })

  it("a push that's gone isn't there", () => {
    expect(startingPointOf({ kind: 'push', key: 'push:gone' }, context(snapshot(theirs), { pushes }))).toBeNull()
  })

  it("the push that created the branch isn't there", () => {
    expect(startingPointOf({ kind: 'push', key: 'push:h1' }, context(snapshot(theirs), { pushes }))).toBeNull()
  })

  it('all changes is always there', () => {
    expect(startingPointOf({ kind: 'all' }, context(snapshot(theirs)))).toEqual({ kind: 'all' })
  })
})
