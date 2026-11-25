import { describe, expect, it } from 'vitest'
import { markCss } from './diffMarks'

describe('markCss', () => {
  it('marks each line of a new-side range, in split and unified columns', () => {
    const css = markCss([{ side: 'new', start: 64, end: 65, tone: 'attention' }])
    for (const line of [64, 65]) {
      expect(css).toContain(`[data-additions] [data-line="${line}"]`)
      expect(css).toContain(`[data-unified] [data-line="${line}"]:not([data-line-type="change-deletion"])`)
    }
    expect(css).not.toContain('[data-line="63"]')
    expect(css).toContain('var(--ui-primary)')
    expect(css).not.toContain('var(--ui-warning)')
  })

  it('marks old-side lines on the deletions column, and on removed and unchanged rows when unified', () => {
    const css = markCss([{ side: 'old', start: 26, end: 26, tone: 'neutral' }])
    expect(css).toContain('[data-deletions] [data-line="26"]')
    expect(css).toContain('[data-unified] [data-line="26"][data-line-type="change-deletion"]')
    expect(css).toContain('[data-unified] [data-alt-line="26"]')
    expect(css).not.toContain('[data-additions]')
    expect(css).toContain('var(--ui-text-dimmed)')
  })

  it('is empty without marks', () => {
    expect(markCss([])).toBe('')
  })
})
