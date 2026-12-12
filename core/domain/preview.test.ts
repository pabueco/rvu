import { describe, expect, it } from 'vitest'
import { agoLabel, agoText, previewOf, shortAgo, shortDuration } from './preview'

describe('previewOf', () => {
  it.each([
    ['**bold** and `code`', 'bold and code'],
    ['# Heading\nbody', 'Heading body'],
    ['- one\n- two', 'one two'],
    ['> quoted', 'quoted'],
    ['see [the docs](https://x.y)', 'see the docs'],
    ['![shot](https://x.y/a.png) done', '[image] done'],
    ['```ts\nconst a = 1\n```\nlook', '[code] look'],
    ['<!-- hidden --> text', 'text'],
    ['<details>x</details>', 'x'],
  ])('%s', (input, expected) => {
    expect(previewOf(input)).toBe(expected)
  })

  it('truncates', () => {
    expect(previewOf('a'.repeat(200), 10)).toHaveLength(10)
  })

  it('handles missing bodies', () => {
    expect(previewOf(undefined)).toBe('')
  })
})

describe('shortDuration', () => {
  it('uses the largest whole unit', () => {
    expect(shortDuration(40_000)).toBe('40s')
    expect(shortDuration(3 * 3_600_000 + 59_000)).toBe('3h')
    expect(shortDuration(65 * 86_400_000)).toBe('2mo')
    expect(shortDuration(-5)).toBe('0s')
  })
})

describe('agoText', () => {
  const now = new Date('2026-01-10T00:00:00Z').getTime()
  it('says how long ago, or just now', () => {
    expect(agoText('2026-01-09T23:30:00Z', now)).toBe('30m ago')
    expect(agoText('2026-01-09T23:59:50Z', now)).toBe('just now')
  })
})

describe('shortAgo', () => {
  const now = new Date('2026-01-10T00:00:00Z').getTime()
  it.each([
    ['2026-01-10T00:00:00Z', 'now'],
    ['2026-01-09T23:30:00Z', '30m'],
    ['2026-01-09T21:00:00Z', '3h'],
    ['2026-01-08T00:00:00Z', '2d'],
    ['2025-12-20T00:00:00Z', '3w'],
    ['2025-10-01T00:00:00Z', '3mo'],
    ['2024-01-01T00:00:00Z', '2y'],
  ])('%s → %s', (iso, expected) => {
    expect(shortAgo(iso, now)).toBe(expected)
  })

  it('says now for under a minute', () => {
    const now = Date.parse('2026-01-01T00:10:00Z')
    expect(shortAgo('2026-01-01T00:09:30Z', now)).toBe('now')
    expect(shortAgo('2026-01-01T00:00:00Z', now)).toBe('10m')
  })

  it('never goes negative when clocks disagree', () => {
    expect(shortAgo('2026-01-11T00:00:00Z', now)).toBe('now')
  })
})

describe('agoLabel', () => {
  const now = Date.parse('2026-01-10T00:00:00Z')
  const twoHoursAgo = '2026-01-09T22:00:00Z'

  it('says how long ago', () => {
    expect(agoLabel(twoHoursAgo, now)).toBe('2h')
  })

  it('marks an approximate time', () => {
    expect(agoLabel(twoHoursAgo, now, true)).toBe('~2h')
  })
})
