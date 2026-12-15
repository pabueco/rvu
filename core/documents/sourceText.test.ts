import { describe, expect, it } from 'vitest'
import {
  alignToSource,
  blockAround,
  lineAt,
  sourceBetween,
  sourceEndAt,
  sourceStartAt,
  valueIndexAt,
} from './sourceText'

describe('alignToSource', () => {
  it('skips the backslash of an escaped character', () => {
    expect(alignToSource('a*b', 'a\\*b')).toEqual([0, 2, 3, 4])
  })

  it('skips the backticks around inline code', () => {
    expect(alignToSource('foo', '`foo`')).toEqual([1, 2, 3, 4])
  })

  it('skips the indent of a wrapped line', () => {
    expect(alignToSource('a\nb', 'a\n   b')).toEqual([0, 1, 5, 6])
  })

  it('takes the space inline code shows for a line break as that line break', () => {
    expect(alignToSource('a b c d', '`a b\nc d`')).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('maps equal strings one to one', () => {
    expect(alignToSource('same', 'same')).toEqual([0, 1, 2, 3, 4])
  })
})

describe('reading an alignment', () => {
  it('starts a range at the character itself, past skipped markup', () => {
    expect(sourceStartAt([0, 2, 3, 4], 1)).toBe(2)
  })

  it('ends a range right after its last character, before skipped markup', () => {
    expect(sourceEndAt([1, 2, 3, 4], 3)).toBe(4)
    expect(sourceEndAt([0, 2, 3, 4], 1)).toBe(1)
    expect(sourceEndAt([1, 2, 3, 4], 0)).toBe(1)
  })

  it('finds the first character at or after a source offset', () => {
    expect(valueIndexAt([0, 2, 3, 4], 1)).toBe(1)
    expect(valueIndexAt([0, 2, 3, 4], 9)).toBe(3)
  })
})

describe('sourceBetween', () => {
  const pick = (value: string, source: string, from: number, to: number) => {
    const { start, end } = sourceBetween(alignToSource(value, source), source, from, to)
    return source.slice(start, end)
  }

  it('keeps the backslash of an escaped character it starts with', () => {
    expect(pick('a*b', 'a\\*b', 1, 2)).toBe('\\*')
    expect(pick('a*b', 'a\\*b', 0, 1)).toBe('a')
  })

  it('leaves other skipped markup before it out', () => {
    expect(pick('a\nb', 'a\n> b', 2, 3)).toBe('b')
  })
})

describe('lineAt', () => {
  it('counts lines from 1', () => {
    expect(lineAt('a\nb\nc', 0)).toBe(1)
    expect(lineAt('a\nb\nc', 4)).toBe(3)
  })
})

describe('blockAround', () => {
  it('is the source between the blank lines around an offset', () => {
    const text = 'one\n\ntwo\nlines\n\nthree'

    expect(blockAround(text, 6)).toBe('two\nlines')
    expect(blockAround(text, 0)).toBe('one')
    expect(blockAround(text, text.length)).toBe('three')
  })
})
