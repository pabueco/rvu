import { describe, expect, it } from 'vitest'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import { nextNeedingYou, stepThread } from './navigation'

const t = (key: string, state: ThreadState = 'needs_you') => ({ state, thread: { key } }) as unknown as ThreadView
const list = [t('a'), t('b'), t('c')]
const key = (v: ThreadView | null) => v?.thread.key ?? null

describe('stepThread', () => {
  it('starts at the top with nothing selected', () => {
    expect(key(stepThread({ threads: list, currentKey: null, lastIndex: 0 }, 1))).toBe('a')
  })

  it('moves in both directions', () => {
    expect(key(stepThread({ threads: list, currentKey: 'b', lastIndex: 1 }, 1))).toBe('c')
    expect(key(stepThread({ threads: list, currentKey: 'b', lastIndex: 1 }, -1))).toBe('a')
  })

  it('stops at the ends', () => {
    expect(key(stepThread({ threads: list, currentKey: 'c', lastIndex: 2 }, 1))).toBe('c')
    expect(key(stepThread({ threads: list, currentKey: 'a', lastIndex: 0 }, -1))).toBe('a')
  })

  it('stays in place when the selected thread left the list', () => {
    expect(key(stepThread({ threads: list, currentKey: 'gone', lastIndex: 1 }, 1))).toBe('b')
    expect(key(stepThread({ threads: list, currentKey: 'gone', lastIndex: 9 }, 1))).toBe('c')
  })

  it('handles an empty list', () => {
    expect(stepThread({ threads: [], currentKey: null, lastIndex: 0 }, 1)).toBeNull()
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
