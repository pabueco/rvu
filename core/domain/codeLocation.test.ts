import { describe, expect, it } from 'vitest'
import { lineLabel, lineSpan, pathWithLines } from './codeLocation'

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
