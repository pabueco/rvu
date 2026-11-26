import { describe, expect, it } from 'vitest'
import { plural } from './words'

describe('plural', () => {
  it('says zero and many with an s', () => {
    expect(plural(0, 'file')).toBe('0 files')
    expect(plural(2, 'file')).toBe('2 files')
  })

  it('says one without an s', () => {
    expect(plural(1, 'file')).toBe('1 file')
  })

  it('pluralizes the last word of a longer noun', () => {
    expect(plural(3, 'pending comment')).toBe('3 pending comments')
  })
})
