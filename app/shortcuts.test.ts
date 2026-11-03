import { describe, expect, it } from 'vitest'
import { SHORTCUTS, shortcutHint, type ShortcutKeys } from './shortcuts'

const steps = (keys: unknown) => keys as ShortcutKeys

describe('SHORTCUTS', () => {
  it('has no duplicates', () => {
    const keys = SHORTCUTS.map(s => JSON.stringify(s.keys))
    expect(new Set(keys).size).toBe(keys.length)
    const ids = SHORTCUTS.map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('doesn\'t bind a key that also starts a sequence', () => {
    const starts = new Set(SHORTCUTS.map(s => steps(s.keys)).filter(k => Array.isArray(k)).map(k => k[0]))
    const singles = SHORTCUTS.map(s => steps(s.keys)).filter(k => typeof k === 'string')
    expect(singles.filter(k => starts.has(k))).toEqual([])
  })
})

describe('shortcutHint', () => {
  it('spells out sequences and single keys', () => {
    expect(shortcutHint('copyBranch')).toBe('c then b')
    expect(shortcutHint('reply')).toBe('r')
  })
})
