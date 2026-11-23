import { describe, expect, it } from 'vitest'
import { EDITOR_SHORTCUTS, findShortcut, SHORTCUTS, type ShortcutKeys } from './shortcuts'

const steps = (keys: unknown) => keys as ShortcutKeys

describe('SHORTCUTS', () => {
  it('has no duplicates', () => {
    const keys = SHORTCUTS.flatMap(s => [s.keys, ...(s.aliases ?? []), ...(s.arrowKey ? [s.arrowKey] : [])]).map(k =>
      JSON.stringify(k),
    )
    expect(new Set(keys).size).toBe(keys.length)
    const ids = [...SHORTCUTS, ...EDITOR_SHORTCUTS].map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("doesn't bind a key that also starts a sequence", () => {
    const starts = new Set(
      SHORTCUTS.map(s => steps(s.keys))
        .filter(k => Array.isArray(k))
        .map(k => k[0]),
    )
    const singles = SHORTCUTS.map(s => steps(s.keys)).filter(k => typeof k === 'string')
    expect(singles.filter(k => starts.has(k))).toEqual([])
  })
})

describe('findShortcut', () => {
  it('finds global and editor shortcuts', () => {
    expect(findShortcut('copyBranch')).toEqual({ label: 'Copy branch name', keys: ['C', 'B'] })
    expect(findShortcut('send')).toEqual({ label: 'Send, or add to your review', keys: 'Mod+Enter' })
  })
})
