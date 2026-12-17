import { describe, expect, it } from 'vitest'
import { markedFirst, parseReferences, placeOfLines, pointsAtLines, type ItemReference } from './references'

describe('parseReferences', () => {
  it('reads lines, where the end is the start and the version the head unless given', () => {
    expect(parseReferences([{ path: 'a.ts', start: 3 }])).toEqual([
      { kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 },
    ])
    expect(parseReferences([{ path: 'a.ts', start: 3, end: 200, at: 'base' }])).toEqual([
      { kind: 'lines', path: 'a.ts', at: 'base', start: 3, end: 200 },
    ])
  })

  it('reads a file, a comment and an item', () => {
    expect(parseReferences([{ path: 'a.ts' }, { comment: 't1' }, { item: 'i2' }])).toEqual([
      { kind: 'file', path: 'a.ts' },
      { kind: 'comment', threadKey: 't1' },
      { kind: 'item', itemKey: 'i2' },
    ])
  })

  it('left out is none', () => {
    expect(parseReferences(undefined)).toEqual([])
  })

  it('takes an empty text for left out', () => {
    expect(parseReferences([{ path: 'a.ts', start: 3, end: '', at: '', show_here: '' }])).toStrictEqual([
      { kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 },
    ])
  })

  it('reads a mark, and leaves out one that says no', () => {
    const asked = [
      { path: 'a.ts', start: 3, show_here: true },
      { path: 'b.ts', show_here: false },
      { comment: 'T1', show_here: null },
    ]

    expect(parseReferences(asked)).toStrictEqual([
      { kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3, showHere: true },
      { kind: 'file', path: 'b.ts' },
      { kind: 'comment', threadKey: 'T1' },
    ])
  })

  it.each([
    ['a.ts', 'references must be a list.'],
    [[{ show_here: true }], 'references[0] needs a path, a comment or an item.'],
    [[{ path: 'a.ts', start: 0 }], 'references[0].start must be a line number from 1.'],
    [[{ path: 'a.ts' }, { path: 'a.ts', start: 1, end: 'x' }], 'references[1].end must be a line number from 1.'],
    [[{ path: 'a.ts', start: 1, at: 'main' }], 'references[0].at must be "base" or "head".'],
    [[{ path: 'a.ts', show_here: 'yes' }], 'references[0].show_here must be true or false.'],
  ])('names what is wrong with the shape of %j', (value, problem) => {
    expect(() => parseReferences(value)).toThrow(problem)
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
