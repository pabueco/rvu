import { describe, expect, it } from 'vitest'
import { shortAgo, shortDuration } from './preview'

describe('shortDuration', () => {
  it('uses the largest whole unit', () => {
    expect(shortDuration(40_000)).toBe('40s')
    expect(shortDuration(3 * 3_600_000 + 59_000)).toBe('3h')
    expect(shortDuration(65 * 86_400_000)).toBe('2mo')
    expect(shortDuration(-5)).toBe('0s')
  })
})

describe('shortAgo', () => {
  it('says now for under a minute', () => {
    const now = Date.parse('2026-01-01T00:10:00Z')
    expect(shortAgo('2026-01-01T00:09:30Z', now)).toBe('now')
    expect(shortAgo('2026-01-01T00:00:00Z', now)).toBe('10m')
  })
})
