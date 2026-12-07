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

describe('unchangedLabel', () => {
  const pushes = [{ key: 'push:p1', actor: 'jonas' }] as PrPush[]

  it('says since when', () => {
    expect(unchangedLabel(2, { kind: 'review' }, pushes)).toBe('2 files unchanged since your review')
    expect(unchangedLabel(1, { kind: 'looked' }, pushes)).toBe('1 file unchanged since you looked')
  })

  it('names who pushed, when known', () => {
    expect(unchangedLabel(3, { kind: 'push', key: 'push:p1' }, pushes)).toBe('3 files unchanged from jonas’s push on')
    expect(unchangedLabel(3, { kind: 'push', key: 'push:zz' }, pushes)).toBe('3 files unchanged from that push on')
  })
})

describe('the diff’s notes on a starting point', () => {
  const pushes = [{ key: 'push:p1', actor: 'jonas' }] as PrPush[]
  const review = { kind: 'review' } as const

  it('says a file is unchanged since the point', () => {
    expect(unchangedNote(review, pushes)).toBe('Unchanged since your review. This is the PR’s whole change.')
    expect(unchangedNote({ kind: 'looked' }, pushes)).toBe('Unchanged since you looked. This is the PR’s whole change.')
    expect(unchangedNote({ kind: 'push', key: 'push:p1' }, pushes)).toBe(
      'Unchanged from jonas’s push on. This is the PR’s whole change.',
    )
    expect(unchangedNote({ kind: 'push', key: 'push:zz' }, pushes)).toBe(
      'Unchanged from that push on. This is the PR’s whole change.',
    )
  })

  it('says why it couldn’t compare, in the status line’s words', () => {
    expect(notComparedNote(review, pushes, { kind: 'failed', reason: 'git broke' })).toBe(
      'Can’t show only what changed since your review: couldn’t compare. This is the PR’s whole change.',
    )
    expect(notComparedNote(review, pushes, { kind: 'unknown_parent' })).toBe(
      'Can’t show only what changed since your review: can’t tell what changed. This is the PR’s whole change.',
    )
    expect(notComparedNote({ kind: 'push', key: 'push:p1' }, pushes, { kind: 'gone', note: GONE_NOTE })).toBe(
      'Can’t show only what changed from jonas’s push on: earlier version gone. This is the PR’s whole change.',
    )
  })

  it('gives git’s reason for a file it couldn’t read', () => {
    expect(unreadNote(review, pushes, 'No local checkout set for this repo')).toBe(
      'Can’t show only what changed since your review: No local checkout set for this repo. This is the PR’s whole change.',
    )
    expect(unreadNote(review, pushes, 'git couldn’t read a.ts at abc1234.')).toBe(
      'Can’t show only what changed since your review: git couldn’t read a.ts at abc1234. This is the PR’s whole change.',
    )
  })
})
