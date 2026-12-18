import { describe, expect, it } from 'vitest'
import { EDITOR_SHORTCUTS, findShortcut, SHORTCUTS, shortcutKeys, type ShortcutKeys } from './shortcuts'

const steps = (keys: unknown) => keys as ShortcutKeys

describe('SHORTCUTS', () => {
  it('has no duplicates', () => {
    const keys = SHORTCUTS.flatMap(s => [s.keys, ...(s.aliases ?? []), ...(s.sideKeys?.keys ?? [])]).map(k =>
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

  it('resolves with Shift+D and starts edits with E', () => {
    expect(shortcutKeys('resolve')).toBe('Shift+D')
    expect(shortcutKeys('editTitle')).toEqual(['E', 'T'])
    expect(shortcutKeys('editDescription')).toEqual(['E', 'D'])
  })
})

describe('the rules', () => {
  it('jumps inside the PR or stack with T, and to pages with G', () => {
    expect(shortcutKeys('goConversation')).toEqual(['T', 'C'])
    expect(shortcutKeys('goFiles')).toEqual(['T', 'F'])
    expect(shortcutKeys('goAgent')).toEqual(['T', 'A'])
    expect(shortcutKeys('goMainThread')).toEqual(['T', 'M'])
    expect(shortcutKeys('goStackPrs')).toEqual(['T', 'P'])
    expect(shortcutKeys('goStack')).toEqual(['G', 'S'])
    expect(shortcutKeys('goPrView')).toEqual(['G', 'P'])
    expect(shortcutKeys('toggleDocumentMarks')).toBe('M')
  })

  it('groups each sequence under its prefix, and names the prefix in the group', () => {
    for (const { keys, group } of SHORTCUTS) {
      const sequence = steps(keys)
      const prefix = Array.isArray(sequence) ? sequence[0] : null
      const named = /· (\w)$/.exec(group)?.[1] ?? null
      expect(named, group).toBe(prefix)
    }
  })
})

describe('findShortcut', () => {
  it('finds global and editor shortcuts', () => {
    expect(findShortcut('copyBranch')).toEqual({ label: 'Copy branch name', keys: ['C', 'B'] })
    expect(findShortcut('send')).toEqual({ label: 'Send, or add to your review', keys: 'Mod+Enter' })
  })

  it('finds the search and its tab', () => {
    expect(findShortcut('searchPr').keys).toBe('Mod+Shift+F')
    expect(findShortcut('goSearch').keys).toEqual(['T', 'S'])
  })
})
