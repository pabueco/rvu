import { describe, expect, it } from 'vitest'
import { nextPickState, pickChanges, pickHint, startStates } from './mixedPick'

describe('nextPickState', () => {
  it('cycles a mixed row through all three', () => {
    expect(nextPickState('some', 'some')).toBe('all')
    expect(nextPickState('all', 'some')).toBe('none')
    expect(nextPickState('none', 'some')).toBe('some')
  })

  it('toggles other rows', () => {
    expect(nextPickState('all', 'all')).toBe('none')
    expect(nextPickState('none', 'all')).toBe('all')
    expect(nextPickState('none', 'none')).toBe('all')
  })
})

describe('startStates', () => {
  it('starts mixed values as some and the rest of chosen as all', () => {
    expect(startStates(['a', 'b'], { partly: { b: 2 } })).toEqual({ a: 'all', b: 'some' })
    expect(startStates(['a'])).toEqual({ a: 'all' })
  })
})

describe('pickChanges', () => {
  it('sends nothing for rows back where they started', () => {
    expect(pickChanges({ a: 'some', b: 'none' }, { a: 'some', b: 'none' })).toEqual({ added: [], removed: [] })
  })

  it('adds rows made all and removes rows made none', () => {
    expect(pickChanges({ a: 'some', b: 'all' }, { a: 'all', b: 'none', c: 'all' })).toEqual({
      added: ['a', 'c'],
      removed: ['b'],
    })
  })
})

describe('pickHint', () => {
  it('hints the count, or what will happen once changed', () => {
    expect(pickHint('some', 'some', 3, 5)).toBe('3 of 5')
    expect(pickHint('some', 'all', 3, 5)).toBe('add to 2')
    expect(pickHint('some', 'none', 3, 5)).toBe('remove from 3')
    expect(pickHint('none', 'all', 0, 5)).toBe('add to 5')
    expect(pickHint('all', 'none', 5, 5)).toBe('remove from 5')
    expect(pickHint('all', 'all', 5, 5)).toBeNull()
  })
})
