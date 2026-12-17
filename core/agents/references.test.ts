import { describe, expect, it } from 'vitest'
import {
  markedFirst,
  parseItemReferences,
  parseReferences,
  placeOfLines,
  pointsAtLines,
  type ItemReference,
} from './references'

describe('parseReferences', () => {
  it('reads lines, where the end is the start and the version the head unless given', () => {
    expect(parseReferences([{ path: 'a.ts', start: 3 }]).references).toEqual([
      { kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 },
    ])
    expect(parseReferences([{ path: 'a.ts', start: 3, end: 200, at: 'base' }]).references).toEqual([
      { kind: 'lines', path: 'a.ts', at: 'base', start: 3, end: 200 },
    ])
  })

  it('reads a file, a comment and an item', () => {
    expect(parseReferences([{ path: 'a.ts' }, { comment: 't1' }, { item: 'i2' }]).references).toEqual([
      { kind: 'file', path: 'a.ts' },
      { kind: 'comment', threadKey: 't1' },
      { kind: 'item', itemKey: 'i2' },
    ])
  })

  it('left out is none', () => {
    expect(parseReferences(undefined)).toEqual({ references: [], errors: [] })
  })

  it('names what is wrong with the shape', () => {
    expect(parseReferences('a.ts').errors).toEqual(['references must be a list.'])
    expect(parseReferences([{}]).errors).toEqual(['references[0] needs a path, a comment or an item.'])
    expect(parseReferences([{ path: 'a.ts', start: 0 }]).errors).toEqual([
      'references[0].start must be a line number from 1.',
    ])
    expect(parseReferences([{ path: 'a.ts' }, { path: 'a.ts', start: 1, end: 'x', at: 'main' }]).errors).toEqual([
      'references[1].end must be a line number from 1.',
      'references[1].at must be "base" or "head".',
    ])
  })
})

describe('parseItemReferences', () => {
  it('reads show_here on an item’s reference', () => {
    const parsed = parseItemReferences([
      { path: 'a.ts', start: 3, show_here: true },
      { path: 'b.ts', show_here: false },
      { comment: 'T1', show_here: null },
    ])

    expect(parsed).toStrictEqual({
      references: [
        { kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3, showHere: true },
        { kind: 'file', path: 'b.ts' },
        { kind: 'comment', threadKey: 'T1' },
      ],
      errors: [],
    })
  })

  it('refuses a show_here that isn’t a boolean', () => {
    expect(parseItemReferences([{ path: 'a.ts', show_here: 'yes' }]).errors).toEqual([
      'references[0].show_here must be true or false.',
    ])
  })

  it('names what else is wrong with the shape', () => {
    expect(parseItemReferences('a.ts').errors).toEqual(['references must be a list.'])
    expect(parseItemReferences([{ show_here: true }]).errors).toEqual([
      'references[0] needs a path, a comment or an item.',
    ])
  })
})

describe('markedFirst', () => {
  const unmarked = { kind: 'file', path: 'a.ts' } as const
  const marked = { kind: 'file', path: 'b.ts', showHere: true } as const
  const pathIn = (path: string) => (references: readonly ItemReference[]) =>
    references.some(reference => reference.kind === 'file' && reference.path === path) ? path : null

  it('looks at the others only when the marked ones have nothing', () => {
    const first = (references: readonly ItemReference[]) => references.length

    expect(markedFirst([unmarked, marked], first)).toBe(1)
    expect(markedFirst([unmarked, marked], pathIn('a.ts'))).toBe('a.ts')
    expect(markedFirst([unmarked, marked], pathIn('c.ts'))).toBeNull()
  })
})

describe('pointsAtLines', () => {
  it('is whether any reference is to lines', () => {
    expect(pointsAtLines([{ kind: 'file', path: 'a.ts' }])).toBe(false)
    expect(
      pointsAtLines([
        { kind: 'file', path: 'a.ts' },
        { kind: 'lines', path: 'a.ts', at: 'head', start: 1, end: 1 },
      ]),
    ).toBe(true)
  })
})

describe('placeOfLines', () => {
  it('says when the lines are from before the PR', () => {
    expect(placeOfLines({ path: 'a.ts', at: 'head', start: 3, end: 3 })).toBe('`a.ts:3`')
    expect(placeOfLines({ path: 'a.ts', at: 'base', start: 3, end: 5 })).toBe('`a.ts:3-5` before this PR')
  })
})
