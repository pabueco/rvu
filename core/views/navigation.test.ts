import { describe, expect, it } from 'vitest'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import { defaultThreadForPr, nextNeedingYou, nextUnsettled, stepItem, threadKeyOf } from './navigation'

const t = (key: string, state: ThreadState = 'needs_you') => ({ state, thread: { key } }) as unknown as ThreadView
const list = [t('a'), t('b'), t('c')]
const key = (v: ThreadView | null) => v?.thread.key ?? null

describe('stepItem', () => {
  it('starts at the top with nothing selected', () => {
    expect(key(stepItem({ items: list, keyOf: threadKeyOf, currentKey: null, lastIndex: 0 }, 1))).toBe('a')
  })

  it('moves in both directions', () => {
    expect(key(stepItem({ items: list, keyOf: threadKeyOf, currentKey: 'b', lastIndex: 1 }, 1))).toBe('c')
    expect(key(stepItem({ items: list, keyOf: threadKeyOf, currentKey: 'b', lastIndex: 1 }, -1))).toBe('a')
  })

  it('stops at the ends', () => {
    expect(key(stepItem({ items: list, keyOf: threadKeyOf, currentKey: 'c', lastIndex: 2 }, 1))).toBe('c')
    expect(key(stepItem({ items: list, keyOf: threadKeyOf, currentKey: 'a', lastIndex: 0 }, -1))).toBe('a')
  })

  it('stays in place when the selected thread left the list', () => {
    expect(key(stepItem({ items: list, keyOf: threadKeyOf, currentKey: 'gone', lastIndex: 1 }, 1))).toBe('b')
    expect(key(stepItem({ items: list, keyOf: threadKeyOf, currentKey: 'gone', lastIndex: 9 }, 1))).toBe('c')
  })

  it('handles an empty list', () => {
    expect(stepItem({ items: [], keyOf: threadKeyOf, currentKey: null, lastIndex: 0 }, 1)).toBeNull()
  })
})

describe('nextNeedingYou', () => {
  const mixed = [t('a', 'waiting'), t('b'), t('c', 'quiet'), t('d')]

  it('finds the next one after the selection, skipping others', () => {
    expect(key(nextNeedingYou(mixed, 'b'))).toBe('d')
  })

  it('starts from the top with nothing selected', () => {
    expect(key(nextNeedingYou(mixed, null))).toBe('b')
  })

  it('wraps around', () => {
    expect(key(nextNeedingYou(mixed, 'd'))).toBe('b')
  })

  it('returns nothing when there are no others', () => {
    expect(nextNeedingYou([t('a', 'waiting')], 'a')).toBeNull()
    expect(nextNeedingYou([t('a')], 'a')).toBeNull()
    expect(nextNeedingYou([], null)).toBeNull()
  })
})

describe('nextUnsettled', () => {
  const mixed = [t('a', 'waiting'), t('b', 'done'), t('c', 'resolved'), t('p', 'pending'), t('d', 'quiet')]

  it('skips done, resolved and pending threads', () => {
    expect(key(nextUnsettled(mixed, 'a'))).toBe('d')
  })

  it('wraps around', () => {
    expect(key(nextUnsettled(mixed, 'd'))).toBe('a')
  })

  it('returns nothing when no other thread is open', () => {
    expect(nextUnsettled([t('a'), t('b', 'done')], 'a')).toBeNull()
  })
})

describe('defaultThreadForPr', () => {
  const on = (threadKey: string, state: ThreadState, kind: string, at: string, prKey = 'o/r#1') =>
    ({
      state,
      thread: { key: threadKey, kind },
      pr: { key: prKey, updatedAt: at },
      lastMessage: { at },
    }) as unknown as ThreadView

  it('picks the newest thread that needs the viewer', () => {
    const threads = [
      on('main', 'waiting', 'main', '3'),
      on('old', 'needs_you', 'code', '1'),
      on('new', 'needs_you', 'code', '2'),
    ]
    expect(key(defaultThreadForPr(threads, 'o/r#1'))).toBe('new')
  })

  it("prefers the main thread if that's what needs the viewer", () => {
    const threads = [on('main', 'needs_you', 'main', '2'), on('code', 'needs_you', 'code', '1')]
    expect(key(defaultThreadForPr(threads, 'o/r#1'))).toBe('main')
  })

  it('falls back to the main thread', () => {
    const threads = [on('code', 'waiting', 'code', '2'), on('main', 'quiet', 'main', '1')]
    expect(key(defaultThreadForPr(threads, 'o/r#1'))).toBe('main')
  })

  it('ignores other PRs', () => {
    const threads = [on('elsewhere', 'needs_you', 'code', '9', 'o/r#2'), on('main', 'quiet', 'main', '1')]
    expect(key(defaultThreadForPr(threads, 'o/r#1'))).toBe('main')
  })

  it("finds nothing on a PR whose threads haven't loaded", () => {
    expect(defaultThreadForPr([], 'o/r#1')).toBeNull()
  })
})
