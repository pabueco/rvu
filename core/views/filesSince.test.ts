import { describe, expect, it } from 'vitest'
import { GONE_NOTE, type ChangesSince } from './changesSince'
import type { PrPush } from '../domain/prPushes'
import { changedSince, notComparedNote, unchangedLabel, unchangedNote, unreadNote } from './filesSince'

describe('changedSince', () => {
  it('no split unless the comparison is ready', () => {
    expect(changedSince(null)).toBeNull()
    expect(changedSince({ kind: 'loading' })).toBeNull()
    expect(changedSince({ kind: 'failed', reason: 'git broke' })).toBeNull()
    expect(changedSince({ kind: 'unknown_parent' })).toBeNull()
    expect(changedSince({ kind: 'gone', note: GONE_NOTE })).toBeNull()
  })

  it('gives the changed paths once ready', () => {
    const ready = { kind: 'ready', changes: { files: ['a.ts', 'b.ts'] } as ChangesSince } as const
    expect(changedSince(ready)).toEqual(new Set(['a.ts', 'b.ts']))
  })
})

const words = { pushes: [{ key: 'push:p1', actor: 'jonas' }] as PrPush[], viewer: 'me' }

describe('unchangedLabel', () => {
  it('says since when', () => {
    expect(unchangedLabel(2, { kind: 'review', login: 'me' }, words)).toBe('2 files unchanged since your review')
    expect(unchangedLabel(1, { kind: 'looked' }, words)).toBe('1 file unchanged since you looked')
    expect(unchangedLabel(2, { kind: 'review', login: 'linus' }, words)).toBe('2 files unchanged since linus’s review')
  })

  it('names who pushed, when known', () => {
    expect(unchangedLabel(3, { kind: 'push', key: 'push:p1' }, words)).toBe('3 files unchanged from jonas’s push on')
    expect(unchangedLabel(3, { kind: 'push', key: 'push:zz' }, words)).toBe('3 files unchanged from that push on')
  })
})

describe('the diff’s notes on a starting point', () => {
  const review = { kind: 'review', login: 'me' } as const

  it('says a file is unchanged since the point', () => {
    expect(unchangedNote(review, words)).toBe('Unchanged since your review. This is the PR’s whole change.')
    expect(unchangedNote({ kind: 'looked' }, words)).toBe('Unchanged since you looked. This is the PR’s whole change.')
    expect(unchangedNote({ kind: 'push', key: 'push:p1' }, words)).toBe(
      'Unchanged from jonas’s push on. This is the PR’s whole change.',
    )
    expect(unchangedNote({ kind: 'push', key: 'push:zz' }, words)).toBe(
      'Unchanged from that push on. This is the PR’s whole change.',
    )
  })

  it('says why it couldn’t compare, in the status line’s words', () => {
    expect(notComparedNote(review, words, { kind: 'failed', reason: 'git broke' })).toBe(
      'Can’t show only what changed since your review: couldn’t compare. This is the PR’s whole change.',
    )
    expect(notComparedNote(review, words, { kind: 'unknown_parent' })).toBe(
      'Can’t show only what changed since your review: can’t tell what changed. This is the PR’s whole change.',
    )
    expect(notComparedNote({ kind: 'push', key: 'push:p1' }, words, { kind: 'gone', note: GONE_NOTE })).toBe(
      'Can’t show only what changed from jonas’s push on: earlier version gone. This is the PR’s whole change.',
    )
  })

  it('gives git’s reason for a file it couldn’t read', () => {
    expect(unreadNote(review, words, 'No local checkout set for this repo')).toBe(
      'Can’t show only what changed since your review: No local checkout set for this repo. This is the PR’s whole change.',
    )
    expect(unreadNote(review, words, 'git couldn’t read a.ts at abc1234.')).toBe(
      'Can’t show only what changed since your review: git couldn’t read a.ts at abc1234. This is the PR’s whole change.',
    )
  })
})
