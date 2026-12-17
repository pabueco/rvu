import { describe, expect, it } from 'vitest'
import { lineLabel, lineSpan, linesInHunk, pathWithLines, placeLabel, placeOf, sideLines } from './codeLocation'
import type { CommentPlace } from './types'

describe('lineSpan', () => {
  it('takes the end alone as one line', () => {
    expect(lineSpan({ start: null, end: 17 })).toEqual({ start: 17, end: 17 })
    expect(lineSpan({ start: 17, end: 22 })).toEqual({ start: 17, end: 22 })
  })

  it('is null without an end, as for a whole file', () => {
    expect(lineSpan(null)).toBeNull()
    expect(lineSpan({ start: 3, end: null })).toBeNull()
  })
})

describe('lineLabel and pathWithLines', () => {
  it('name one line', () => {
    expect(lineLabel({ start: 17, end: 17 })).toBe('L17')
    expect(pathWithLines('a/b.ts', { start: 17, end: 17 })).toBe('a/b.ts:17')
  })

  it('name a range', () => {
    expect(lineLabel({ start: 17, end: 22 })).toBe('L17–22')
    expect(pathWithLines('a/b.ts', { start: 17, end: 22 })).toBe('a/b.ts:17-22')
  })

  it('leave the path alone without lines', () => {
    expect(pathWithLines('a/b.ts', null)).toBe('a/b.ts')
  })
})

describe('placeOf', () => {
  const thread = { kind: 'code' as const, place: undefined, lineRange: { start: null, end: 42 }, isOutdated: false }

  it('reads a thread stored before sides were known as on the new side', () => {
    expect(placeOf(thread)).toEqual({ subject: 'lines', side: 'new', startSide: 'new', start: 42, end: 42 })
  })

  it('has no place for an outdated thread', () => {
    expect(placeOf({ ...thread, isOutdated: true })).toBeNull()
  })

  it('takes a known place as it is', () => {
    const place: CommentPlace = { subject: 'lines', side: 'old', startSide: 'old', start: 3, end: 4 }
    expect(placeOf({ ...thread, place })).toBe(place)
  })
})

describe('linesInHunk', () => {
  it("takes the lines the comment was written on, as the hunk doesn't move with the thread", () => {
    const moved = { lineRange: { start: 28, end: 30 }, originalRange: { start: 23, end: 25 } }
    expect(linesInHunk(moved)).toEqual({ side: 'new', start: 23, end: 25 })
  })

  it('reads a thread without lines on the new side as on the old one', () => {
    expect(linesInHunk({ lineRange: { start: 22, end: 26 }, originalRange: null })).toEqual({
      side: 'old',
      start: 22,
      end: 26,
    })
  })

  it('takes the current lines of a thread stored before the original ones were read', () => {
    expect(linesInHunk({ lineRange: { start: null, end: 42 } })).toEqual({ side: 'new', start: 42, end: 42 })
  })

  it('has none for a whole file', () => {
    expect(linesInHunk({ lineRange: { start: null, end: null }, originalRange: null })).toBeNull()
  })
})

describe('placeLabel', () => {
  const lines = (side: 'old' | 'new', start: number, end: number): CommentPlace => ({
    subject: 'lines',
    side,
    startSide: side,
    start,
    end,
  })

  it('names files, lines and the old side', () => {
    expect(placeLabel({ subject: 'file' })).toBe('File')
    expect(placeLabel(lines('new', 165, 165))).toBe('Line 165')
    expect(placeLabel(lines('new', 64, 65))).toBe('Lines 64–65')
    expect(placeLabel(lines('old', 26, 26))).toBe('Line 26 (old)')
    expect(placeLabel(null)).toBe('Outdated')
  })
})

describe('a range that starts on the other side', () => {
  const crossing: CommentPlace = { subject: 'lines', side: 'new', startSide: 'old', start: 5, end: 7 }

  it('is taken as its last line, as numbers on two sides have no order', () => {
    expect(sideLines(crossing)).toEqual({ side: 'new', start: 7, end: 7 })
    expect(placeLabel(crossing)).toBe('Line 7')
  })
})
