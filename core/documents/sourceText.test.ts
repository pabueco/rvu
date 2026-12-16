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

/** The source each shown character came from. */
const pieces = (value: string, source: string) =>
  alignToSource(value, source).map(({ start, end }) => source.slice(start, end))

describe('alignToSource', () => {
  it('skips the backslash of an escaped character', () => {
    expect(alignToSource('a*b', 'a\\*b').map(({ start }) => start)).toEqual([0, 2, 3])
  })

  it('skips the backticks around inline code', () => {
    expect(alignToSource('foo', '`foo`').map(({ start }) => start)).toEqual([1, 2, 3])
  })

  it('skips the indent of a wrapped line', () => {
    expect(alignToSource('a\nb', 'a\n   b').map(({ start }) => start)).toEqual([0, 1, 5])
  })

  it('takes the space inline code shows for a line break as that line break', () => {
    expect(pieces('a b c d', '`a b\nc d`')).toEqual(['a', ' ', 'b', '\n', 'c', ' ', 'd'])
  })

  it('maps equal strings one to one', () => {
    expect(pieces('same', 'same')).toEqual(['s', 'a', 'm', 'e'])
  })
})

describe('reading an alignment', () => {
  const escaped = alignToSource('a*b', 'a\\*b')

  it('starts a range at the character itself, past skipped markup', () => {
    expect(sourceStartAt(escaped, 1)).toBe(2)
  })

  it('ends a range right after its last character, before skipped markup', () => {
    expect(sourceEndAt(alignToSource('foo', '`foo`'), 3)).toBe(4)
    expect(sourceEndAt(escaped, 1)).toBe(1)
    expect(sourceEndAt(alignToSource('foo', '`foo`'), 0)).toBe(1)
  })

  it('finds the first character at or after a source offset', () => {
    expect(valueIndexAt(escaped, 1)).toBe(1)
    expect(valueIndexAt(escaped, 9)).toBe(3)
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

  it('takes an entity as the character it stands for', () => {
    const source = 'Use a &lt; b when c < d &amp; amp holds.'
    const value = 'Use a < b when c < d & amp holds.'
    const pickWords = (words: string) => pick(value, source, value.indexOf(words), value.indexOf(words) + words.length)

    expect(pickWords('b when')).toBe('b when')
    expect(pickWords('a < b')).toBe('a &lt; b')
    expect(pickWords('a <')).toBe('a &lt;')
    expect(pickWords('< b')).toBe('&lt; b')
    expect(pickWords('amp')).toBe('amp')
  })

  it('takes an emoji written as an entity as one character', () => {
    const source = 'Party &#x1F389; time &amp; more'
    const value = 'Party 🎉 time & more'
    const pickWords = (words: string) => pick(value, source, value.indexOf(words), value.indexOf(words) + words.length)

    expect(pickWords('🎉')).toBe('&#x1F389;')
    expect(pickWords('time')).toBe('time')
    expect(pickWords('& more')).toBe('&amp; more')

    const afterEmoji = source.indexOf(' time')
    expect(valueIndexAt(alignToSource(value, source), afterEmoji)).toBe(value.indexOf(' time'))
  })

  it('takes what looks like an entity as it is where the text shows it so', () => {
    expect(pick('a &lt; b', '`a &lt; b`', 2, 6)).toBe('&lt;')
    expect(pick('R&D; b', 'R&D; b', 1, 4)).toBe('&D;')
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
