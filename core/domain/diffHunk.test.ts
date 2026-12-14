import { describe, expect, it } from 'vitest'
import { clipPatch, contextHunk } from './diffHunk'

describe('contextHunk', () => {
  it('draws lines of a text as context', () => {
    expect(contextHunk('a\nb\nc\nd', 2, 3)).toBe('@@ -2,2 +2,2 @@\n b\n c')
  })
})

describe('clipPatch', () => {
  const patch = [
    '@@ -10,4 +10,5 @@',
    ' ten',
    '-old eleven',
    '+new eleven',
    '+new twelve',
    ' thirteen',
    ' fourteen',
  ].join('\n')

  it('keeps the new lines in range, with the removed lines between them', () => {
    const withGap = patch.replace('+new twelve', '-gap\n+new twelve')

    expect(clipPatch(withGap, 'new', 11, 13)).toBe(
      ['@@ -12,2 +11,3 @@', '+new eleven', '-gap', '+new twelve', ' thirteen'].join('\n'),
    )
    expect(clipPatch(patch, 'new', 11, 13)).toBe(
      ['@@ -12,1 +11,3 @@', '+new eleven', '+new twelve', ' thirteen'].join('\n'),
    )
  })

  it('drops the removed lines outside the range', () => {
    expect(clipPatch(patch, 'new', 12, 13)).toBe(['@@ -12,1 +12,2 @@', '+new twelve', ' thirteen'].join('\n'))
  })

  it('clips on the old side too', () => {
    expect(clipPatch(patch, 'old', 10, 11)).toBe(['@@ -10,2 +10,1 @@', ' ten', '-old eleven'].join('\n'))
  })

  it('is null when no hunk reaches the range', () => {
    expect(clipPatch(patch, 'new', 40, 50)).toBeNull()
  })
})
