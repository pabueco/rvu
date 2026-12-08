import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '../testing/builders'
import type { PrPush } from './prPushes'
import {
  choiceKey,
  latestReview,
  latestReviews,
  lookAt,
  startingPointOf,
  suggestedChoice,
  type SeenHeads,
  type StartingPointContext,
} from './startingPoint'
import type { Actor, ConvEvent, PullSnapshot } from './types'

const viewer = { login: 'me', teams: [] }

const T1 = '2026-12-01T10:00:00Z'
const T2 = '2026-12-01T11:00:00Z'
const T3 = '2026-12-01T12:00:00Z'

const theirs = pr(1)
const linus: Actor = { login: 'linus', kind: 'user' }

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

const bodiless = (id: string, at: string, actor = me) => review(id, at, { actor, body: '', reviewState: 'COMMENTED' })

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

    expect(latestReview(s, 'me')).toBe(later)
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

    expect(latestReview(s, 'me')).toBe(earlier)
  })

  it('a lone new comment counts', () => {
    const thread = codeThread(theirs, 't1')
    const lone = bodiless('r2', T2)
    const s = snapshot(theirs, {
      threads: [thread],
      events: [review('r1', T1), lone, inReview(comment(thread.key, theirs.key, me, T2), 'r2')],
    })

    expect(latestReview(s, 'me')).toBe(lone)
  })

  it('a dismissed review counts', () => {
    const dismissed = review('r2', T2, { reviewState: 'DISMISSED' })
    const s = snapshot(theirs, { events: [review('r1', T1), dismissed] })

    expect(latestReview(s, 'me')).toBe(dismissed)
  })

  it("pending reviews don't count", () => {
    const s = snapshot(theirs, { events: [review('r1', T1, { pending: true })] })

    expect(latestReview(s, 'me')).toBeNull()
  })

  it("a review without its commit doesn't count", () => {
    const s = snapshot(theirs, { events: [review('r1', T1, { commit: undefined })] })

    expect(latestReview(s, 'me')).toBeNull()
  })

  it("others' reviews don't count", () => {
    const s = snapshot(theirs, { events: [review('r1', T1, { actor: anna })] })

    expect(latestReview(s, 'me')).toBeNull()
  })

  it('another reviewer’s latest review', () => {
    const linuss = review('r2', T2, { actor: linus })
    const s = snapshot(theirs, { events: [review('r1', T1, { actor: linus }), linuss, review('r3', T3)] })

    expect(latestReview(s, 'linus')).toBe(linuss)
  })
})

describe('latestReviews', () => {
  const jonas: Actor = { login: 'jonas', kind: 'user' }
  const rabbit: Actor = { login: 'coderabbit', kind: 'bot' }
  const copilot: Actor = { login: 'copilot', kind: 'bot' }

  it('takes one per login, the latest', () => {
    const linuss = review('r2', T2, { actor: linus })
    const s = snapshot(theirs, { events: [review('r1', T1, { actor: linus }), linuss] })

    expect(latestReviews(s)).toEqual([linuss])
  })

  it('leaves out the author’s own', () => {
    const linuss = review('r2', T1, { actor: linus })
    const s = snapshot(theirs, { events: [review('r1', T2, { actor: anna }), linuss] })

    expect(latestReviews(s)).toEqual([linuss])
  })

  it('lists people before bots, each by latest first', () => {
    const events = [
      review('r1', T1, { actor: jonas }),
      review('r2', T2, { actor: rabbit }),
      review('r3', T2, { actor: linus }),
      review('r4', T3, { actor: copilot }),
    ]
    const s = snapshot(theirs, { events })

    expect(latestReviews(s).map(r => r.id)).toEqual(['r3', 'r1', 'r4', 'r2'])
  })

  it('leaves out a review that only wraps a reply', () => {
    const thread = codeThread(theirs, 't1')
    const s = snapshot(theirs, {
      threads: [thread],
      events: [
        comment(thread.key, theirs.key, me, T1),
        bodiless('r2', T2, linus),
        inReview(comment(thread.key, theirs.key, linus, T2), 'r2'),
      ],
    })

    expect(latestReviews(s)).toEqual([])
  })

  it('keeps a dismissed one', () => {
    const dismissed = review('r1', T1, { actor: linus, reviewState: 'DISMISSED' })
    const s = snapshot(theirs, { events: [dismissed] })

    expect(latestReviews(s)).toEqual([dismissed])
  })
})

describe('startingPointOf', () => {
  const pushes = [push('h1', T1, null), push('h2', T2, 'h1'), push('h3', T3, 'h2')]

  it('since your review starts at the head it was made on', () => {
    const s = snapshot(theirs, { events: [review('r1', T1)] })

    expect(startingPointOf({ kind: 'review', login: 'me' }, context(s))).toEqual({
      kind: 'review',
      head: 'h-r1',
      at: T1,
    })
  })

  it("since your review isn't there without a review", () => {
    expect(startingPointOf({ kind: 'review', login: 'me' }, context(snapshot(theirs)))).toBeNull()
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

describe('choiceKey', () => {
  it('keys each kind of choice, and a push by its own key', () => {
    expect(choiceKey({ kind: 'all' })).toBe('all')
    expect(choiceKey({ kind: 'looked' })).toBe('looked')
    expect(choiceKey({ kind: 'review', login: 'linus' })).toBe('review:linus')
    expect(choiceKey({ kind: 'push', key: 'push:c3' })).toBe('push:c3')
  })
})

describe('suggestedChoice', () => {
  const mine = pr(2, { author: me })

  it("offers your review on someone else's PR you reviewed", () => {
    const s = snapshot(theirs, { events: [review('r1', T1)] })

    expect(suggestedChoice(context(s), false)).toEqual({ kind: 'review', login: 'me' })
  })

  it('offers since you looked on the visit that moved the seen heads', () => {
    expect(suggestedChoice(context(snapshot(mine), { seen: seenTwice }), true)).toEqual({ kind: 'looked' })
  })

  it('offers nothing on a later visit to the same head', () => {
    expect(suggestedChoice(context(snapshot(mine), { seen: seenTwice }), false)).toBeNull()
  })

  it('offers nothing on a PR never looked at', () => {
    expect(suggestedChoice(context(snapshot(mine)), true)).toBeNull()
  })

  it('offers no review with reviews off', () => {
    const s = snapshot(theirs, { events: [review('r1', T1)] })

    expect(suggestedChoice(context(s, { seen: seenTwice }), true, { reviews: false })).toEqual({ kind: 'looked' })
    expect(suggestedChoice(context(s, { seen: seenOnce }), true, { reviews: false })).toBeNull()
  })
})
