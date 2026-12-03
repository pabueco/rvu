import { describe, expect, it } from 'vitest'
import {
  bulkLabelChanges,
  bulkReviewerChanges,
  bulkStateChanges,
  keysBetween,
  labelChanges,
  reviewerChanges,
  selectionTally,
} from './bulkEdit'
import type { ConvEvent, PullRequest, PullSnapshot, ReviewRequest } from './types'

const viewer = { login: 'Me' }

function pr(number: number, extra: Partial<PullRequest> = {}): PullRequest {
  return {
    key: `o/r#${number}`,
    number,
    status: 'open',
    merged: false,
    isDraft: false,
    author: { login: 'me', kind: 'user' },
    reviewRequests: [],
    ...extra,
  } as PullRequest
}

function snapshot(
  pull: PullRequest,
  events: ConvEvent[] = [],
  reviewRequestedAt?: Record<string, string>,
): PullSnapshot {
  return { pr: pull, threads: [], events, reviewRequestedAt } as unknown as PullSnapshot
}

describe('bulkStateChanges', () => {
  it("moves the viewer's PRs that aren't there yet", () => {
    const { plans, notYours } = bulkStateChanges(
      [pr(1, { isDraft: true }), pr(2), pr(3, { isDraft: true })],
      'open',
      viewer,
    )
    expect(plans.map(p => [p.pr.number, p.changes])).toEqual([
      [1, ['ready']],
      [3, ['ready']],
    ])
    expect(notYours).toBe(0)
  })

  it("leaves out and counts others' PRs", () => {
    const { plans, notYours } = bulkStateChanges(
      [pr(1), pr(2, { author: { login: 'sam', kind: 'user' } })],
      'draft',
      viewer,
    )
    expect(plans.map(p => p.pr.number)).toEqual([1])
    expect(notYours).toBe(1)
  })

  it('reopens a closed PR, but never a merged one', () => {
    const { plans } = bulkStateChanges(
      [pr(1, { status: 'closed' }), pr(2, { status: 'closed', merged: true })],
      'draft',
      viewer,
    )
    expect(plans.map(p => [p.pr.number, p.changes])).toEqual([[1, ['reopen', 'draft']]])
  })
})

describe('bulkReviewerChanges', () => {
  const requested = (...logins: string[]): ReviewRequest[] => logins.map(login => ({ kind: 'user', login }))

  it('asks everyone on each PR', () => {
    const plans = bulkReviewerChanges([snapshot(pr(1)), snapshot(pr(2))], ['ann', 'bob'], [])
    expect(plans.map(p => [p.pr.number, p.added])).toEqual([
      [1, ['ann', 'bob']],
      [2, ['ann', 'bob']],
    ])
  })

  it('leaves out the author and anyone already asked', () => {
    const plans = bulkReviewerChanges(
      [
        snapshot(pr(1, { author: { login: 'Ann', kind: 'user' } })),
        snapshot(pr(2, { reviewRequests: requested('BOB') })),
        snapshot(pr(3, { reviewRequests: requested('ann', 'bob') })),
      ],
      ['ann', 'bob'],
      [],
    )
    expect(plans.map(p => [p.pr.number, p.added])).toEqual([
      [1, ['bob']],
      [2, ['ann']],
    ])
  })

  it('asks again someone who answered their request', () => {
    const review = {
      kind: 'review',
      actor: { login: 'bob', kind: 'user' },
      reviewState: 'APPROVED',
      at: '2026-01-02',
    } as ConvEvent
    const plans = bulkReviewerChanges(
      [snapshot(pr(1, { reviewRequests: requested('bob') }), [review], { bob: '2026-01-01' })],
      ['bob'],
      [],
    )
    expect(plans.map(p => p.added)).toEqual([['bob']])
  })

  it('takes back only open requests, whatever the case', () => {
    const plans = bulkReviewerChanges(
      [snapshot(pr(1, { reviewRequests: requested('BOB') })), snapshot(pr(2))],
      [],
      ['bob'],
    )
    expect(plans.map(p => [p.pr.number, p.added, p.removed])).toEqual([[1, [], ['bob']]])
  })
})

describe('keysBetween', () => {
  const keys = ['a', 'b', 'c', 'd']

  it('takes both ends and what lies between, either way', () => {
    expect(keysBetween(keys, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(keysBetween(keys, 'd', 'b')).toEqual(['b', 'c', 'd'])
  })

  it('takes one key from itself to itself', () => {
    expect(keysBetween(keys, 'c', 'c')).toEqual(['c'])
  })

  it("takes only the target when the start isn't listed", () => {
    expect(keysBetween(keys, 'x', 'c')).toEqual(['c'])
  })
})

describe('reviewerChanges', () => {
  it('adds the new and removes the dropped, ignoring case', () => {
    expect(reviewerChanges(['ann', 'Bob'], ['bob', 'cat'])).toEqual({ added: ['cat'], removed: ['ann'] })
  })

  it('changes nothing when the same people are chosen', () => {
    expect(reviewerChanges(['ann'], ['ANN'])).toEqual({ added: [], removed: [] })
  })
})

describe('labelChanges', () => {
  it('adds what was ticked and removes what was unticked, leaving the rest', () => {
    expect(labelChanges(['L1', 'L2'], ['L2', 'L3'])).toEqual({ added: ['L3'], removed: ['L1'] })
  })

  it('has nothing to send for the same picks', () => {
    expect(labelChanges(['L1'], ['L1'])).toEqual({ added: [], removed: [] })
  })
})

describe('bulkLabelChanges', () => {
  const has = (number: number, ...ids: string[]) =>
    pr(number, { labels: ids.map(id => ({ id, name: id, color: 'ededed' })) })

  it('adds only what each PR lacks and removes only what it has, leaving out PRs with nothing to do', () => {
    const plans = bulkLabelChanges([has(1, 'L1'), has(2, 'L1', 'L2'), has(3, 'L2')], ['L1'], ['L2'])
    expect(plans.map(p => [p.pr.number, p.added, p.removed])).toEqual([
      [2, [], ['L2']],
      [3, ['L1'], ['L2']],
    ])
  })
})

describe('selectionTally', () => {
  it('lists every value once and counts the ones only some PRs have', () => {
    expect(selectionTally([['a', 'b'], ['a'], ['a', 'c']])).toEqual({
      any: ['a', 'b', 'c'],
      partly: { b: 1, c: 1 },
      total: 3,
    })
  })

  it('is empty for PRs with nothing', () => {
    expect(selectionTally([[], []])).toEqual({ any: [], partly: {}, total: 2 })
  })
})
