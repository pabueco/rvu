import { describe, expect, it } from 'vitest'
import { pushedSeenMarks, seenState, type SeenContext, type ViewedState } from './fileSeen'
import type { FileChange } from './prFiles'

const file = (path: string, blobSha: string | null): FileChange =>
  ({ path, previousPath: null, status: blobSha ? 'modified' : 'removed', additions: 0, deletions: 0, blobSha, patch: '' })

const context = (
  remote: FileChange[],
  viewed: Record<string, ViewedState> = {},
  marks: Record<string, string[]> = {},
): SeenContext => ({
  remote: new Map(remote.map(f => [f.path, f])),
  viewed,
  localMarks: new Map(Object.entries(marks).map(([path, keys]) => [path, new Set(keys)])),
})

describe('seenState', () => {
  it('follows the host for the host\'s own content', () => {
    const remote = [file('a', '1')]
    expect(seenState(file('a', '1'), context(remote, { a: 'viewed' }))).toBe('seen')
    expect(seenState(file('a', '1'), context(remote, { a: 'dismissed' }))).toBe('changed')
    expect(seenState(file('a', '1'), context(remote, { a: 'unviewed' }))).toBe('unseen')
    expect(seenState(file('a', '1'), context(remote))).toBe('unseen')
  })

  it('uses local marks for content the host doesn\'t have', () => {
    const remote = [file('a', '1')]
    expect(seenState(file('a', '2'), context(remote, {}, { a: ['2'] }))).toBe('seen')
    expect(seenState(file('b', '9'), context(remote, {}, { b: ['9'] }))).toBe('seen')
    expect(seenState(file('b', '9'), context(remote))).toBe('unseen')
  })

  it('says changed when another version was seen', () => {
    const remote = [file('a', '1')]
    expect(seenState(file('a', '2'), context(remote, { a: 'viewed' }))).toBe('changed')
    expect(seenState(file('a', '3'), context(remote, {}, { a: ['2'] }))).toBe('changed')
  })

  it('counts a local mark that a push has made the host\'s content', () => {
    expect(seenState(file('a', '2'), context([file('a', '2')], { a: 'dismissed' }, { a: ['2'] }))).toBe('seen')
  })

  it('handles removed files by their removal', () => {
    expect(seenState(file('gone', null), context([file('gone', null)], { gone: 'viewed' }))).toBe('seen')
  })
})

describe('pushedSeenMarks', () => {
  it('lists local marks on content the host now has', () => {
    const ctx = context([file('a', '2'), file('b', '5')], { b: 'viewed' }, { a: ['1', '2'], b: ['5'], c: ['7'] })
    expect(pushedSeenMarks(ctx)).toEqual([
      { path: 'a', contentKey: '2', viewedOnHost: false },
      { path: 'b', contentKey: '5', viewedOnHost: true },
    ])
  })
})
