import { describe, expect, it } from 'vitest'
import type { ConvEvent, ThreadRecord } from '../domain/types'
import { overrideTime, quoteFor, replyTarget } from './reply'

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

const review: ConvEvent = {
  id: 'R', kind: 'review', prKey: 'o/r#1', threadKey: 'K', at: 't', actor: { login: 'anna', kind: 'user' }, body: 'one\ntwo',
}

describe('replyTarget', () => {
  it('replies in a code thread', () => {
    expect(replyTarget(thread({}), 'PR', 'hi', null)).toEqual({ kind: 'thread', threadId: 'T1', body: 'hi' })
  })

  it('comments on the PR for the main thread, with no link', () => {
    expect(replyTarget(thread({ kind: 'main' }), 'PR', 'hi', null)).toEqual({ kind: 'comment', prNodeId: 'PR', body: 'hi', linkTo: null })
  })

  it('quotes a review summary and links back to it', () => {
    expect(replyTarget(thread({ kind: 'review_summary' }), 'PR', 'hi', review)).toEqual({
      kind: 'comment',
      prNodeId: 'PR',
      body: '@anna wrote:\n> one\n> two\n\nhi',
      linkTo: 'K',
    })
  })

  it('refuses when replying isn\'t possible', () => {
    expect(replyTarget(thread({ can: { reply: false, resolve: false, unresolve: false } }), 'PR', 'hi', null)).toBeNull()
    expect(replyTarget(thread({ kind: 'review_request' }), 'PR', 'hi', null)).toBeNull()
    expect(replyTarget(thread({ remoteId: null }), 'PR', 'hi', null)).toBeNull()
  })
})

describe('quoteFor', () => {
  it('shortens long reviews', () => {
    expect(quoteFor({ ...review, body: 'a\nb\nc\nd' })).toBe('@anna wrote:\n> a\n> b\n> c\n> …\n\n')
  })

  it('does not leave trailing spaces on blank lines', () => {
    expect(quoteFor({ ...review, body: 'a\n\nb' })).toBe('@anna wrote:\n> a\n>\n> b\n\n')
  })

  it('is empty when there is nothing to quote', () => {
    expect(quoteFor(null)).toBe('')
    expect(quoteFor({ ...review, body: '' })).toBe('')
  })
})

describe('overrideTime', () => {
  it('uses now, unless a message is newer', () => {
    expect(overrideTime('2026-01-02T00:00:00Z', '2026-01-01T00:00:00Z')).toBe('2026-01-02T00:00:00Z')
    expect(overrideTime('2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z')).toBe('2026-01-02T00:00:00Z')
    expect(overrideTime('2026-01-01T00:00:00Z', null)).toBe('2026-01-01T00:00:00Z')
  })
})
