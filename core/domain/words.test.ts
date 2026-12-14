import { describe, expect, it } from 'vitest'
import { actorName, capitalizeFirst, plural, shortSha } from './words'

describe('plural', () => {
  it('takes an irregular plural', () => {
    expect(plural(2, 'push', 'pushes')).toBe('2 pushes')
    expect(plural(1, 'push', 'pushes')).toBe('1 push')
  })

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

describe('capitalizeFirst', () => {
  it.each([
    ['use shared header', 'Use shared header'],
    ['"quoted" title', '"Quoted" title'],
    ['Already capitalized', 'Already capitalized'],
    ['2 bugs fixed', '2 bugs fixed'],
    ['ägypten', 'Ägypten'],
    ['', ''],
  ])('turns %j into %j', (text, expected) => {
    expect(capitalizeFirst(text)).toBe(expected)
  })
})

describe('actorName', () => {
  it('calls the viewer You, whatever the case, and a deleted account Someone', () => {
    expect(actorName('ME', 'me')).toBe('You')
    expect(actorName('linus', 'me')).toBe('linus')
    expect(actorName(undefined, 'me')).toBe('Someone')
  })
})

describe('shortSha', () => {
  it('keeps a commit’s first seven characters', () => {
    expect(shortSha('9be012a5c31')).toBe('9be012a')
  })
})
