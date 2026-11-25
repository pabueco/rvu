import { describe, expect, it } from 'vitest'
import type { ThreadRecord } from '../domain/types'
import { overrideTime, replyTarget, resolvingLabel } from './reply'

const thread = (extra: Partial<ThreadRecord>): ThreadRecord => ({
  key: 'K',
  prKey: 'o/r#1',
  kind: 'code',
  remoteId: 'T1',
  isResolved: false,
  isOutdated: false,
  path: null,
  lineRange: null,
  diffHunk: null,
  can: { reply: true, resolve: false, unresolve: false },
  url: '',
  ...extra,
})

describe('replyTarget', () => {
  it('replies in a code thread', () => {
    expect(replyTarget(thread({}), 'PR', 'hi')).toEqual({ kind: 'thread', threadId: 'T1', body: 'hi', review: null })
  })

  it('adds a code-thread reply to the pending review, starting one if there is none', () => {
    expect(replyTarget(thread({}), 'PR', 'hi', { how: 'review', pendingReviewId: 'PRR' })).toEqual({
      kind: 'thread',
      threadId: 'T1',
      body: 'hi',
      review: { prNodeId: 'PR', pendingReviewId: 'PRR' },
    })
    expect(replyTarget(thread({}), 'PR', 'hi', { how: 'review' })).toMatchObject({ review: { pendingReviewId: null } })
  })

  it('puts any code-thread reply in a pending review, as GitHub does', () => {
    expect(replyTarget(thread({}), 'PR', 'hi', { pendingReviewId: 'PRR' })).toMatchObject({
      review: { pendingReviewId: 'PRR' },
    })
    expect(replyTarget(thread({ kind: 'main' }), 'PR', 'hi', { pendingReviewId: 'PRR' })).toMatchObject({
      kind: 'comment',
    })
  })

  it('adds nothing but code-thread replies to a review', () => {
    expect(replyTarget(thread({ kind: 'main' }), 'PR', 'hi', { how: 'review' })).toBeNull()
    expect(replyTarget(thread({ kind: 'review_summary' }), 'PR', 'hi', { how: 'review' })).toBeNull()
  })

  it('comments on the PR for the main thread, with no link', () => {
    expect(replyTarget(thread({ kind: 'main' }), 'PR', 'hi')).toEqual({
      kind: 'comment',
      prNodeId: 'PR',
      body: 'hi',
      linkTo: null,
    })
  })

  it('posts a reply to a review summary as written, linked back to it', () => {
    expect(replyTarget(thread({ kind: 'review_summary' }), 'PR', 'hi')).toEqual({
      kind: 'comment',
      prNodeId: 'PR',
      body: 'hi',
      linkTo: 'K',
    })
  })

  it('submits a review from the main thread, and only there', () => {
    expect(replyTarget(thread({ kind: 'main' }), 'PR', '', { verdict: 'approve' })).toEqual({
      kind: 'review',
      prNodeId: 'PR',
      verdict: 'approve',
      body: '',
      pendingReviewId: null,
    })
    expect(
      replyTarget(thread({ kind: 'main' }), 'PR', '', { verdict: 'comment', pendingReviewId: 'PRR' }),
    ).toMatchObject({ kind: 'review', pendingReviewId: 'PRR' })
    expect(replyTarget(thread({}), 'PR', 'hi', { verdict: 'approve' })).toBeNull()
  })

  it("refuses when replying isn't possible", () => {
    expect(replyTarget(thread({ can: { reply: false, resolve: false, unresolve: false } }), 'PR', 'hi')).toBeNull()
    expect(replyTarget(thread({ kind: 'description' }), 'PR', 'hi')).toBeNull()
    expect(replyTarget(thread({ remoteId: null }), 'PR', 'hi')).toBeNull()
  })
})

describe('overrideTime', () => {
  it('uses now, unless a message is newer', () => {
    expect(overrideTime('2026-01-02T00:00:00Z', '2026-01-01T00:00:00Z')).toBe('2026-01-02T00:00:00Z')
    expect(overrideTime('2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z')).toBe('2026-01-02T00:00:00Z')
    expect(overrideTime('2026-01-01T00:00:00Z', null)).toBe('2026-01-01T00:00:00Z')
  })
})

describe('resolvingLabel', () => {
  it('says the send resolves the thread too', () => {
    expect(resolvingLabel('Send now')).toBe('Send and resolve')
    expect(resolvingLabel('Add to review')).toBe('Add to review and resolve')
  })
})
