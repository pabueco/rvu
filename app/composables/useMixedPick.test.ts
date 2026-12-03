import { describe, expect, it } from 'vitest'
import { useMixedPick } from './useMixedPick'

describe('useMixedPick', () => {
  const mixed = { partly: { b: 2 }, total: 5 }

  it('moves only the row the menu toggled, so a mixed row comes back to mixed', () => {
    const pick = useMixedPick()
    pick.start(['a', 'b'], mixed)
    expect(pick.picked.value).toEqual(['a'])

    pick.picked.value = ['a', 'b']
    expect(pick.picked.value).toEqual(['a', 'b'])
    pick.picked.value = ['a']
    expect(pick.isMixed('b')).toBe(false)
    pick.picked.value = ['a', 'b']
    expect(pick.isMixed('b')).toBe(true)
    expect(pick.picked.value).toEqual(['a'])
    expect(pick.changes()).toEqual({ added: [], removed: [] })
  })

  it('hints the count, then what closing will do', () => {
    const pick = useMixedPick()
    pick.start(['a', 'b'], mixed)
    expect(pick.hint('b', mixed)).toBe('2 of 5')

    pick.picked.value = []
    expect(pick.hint('a', mixed)).toBe('remove from 5')
    expect(pick.isChanged('a')).toBe(true)
    expect(pick.changes()).toEqual({ added: [], removed: ['a'] })
  })

  it('toggles every row of a single PR between ticked and not', () => {
    const pick = useMixedPick()
    pick.start(['a'])

    pick.picked.value = ['a', 'c']
    pick.picked.value = ['c']
    expect(pick.changes()).toEqual({ added: ['c'], removed: ['a'] })
  })
})
