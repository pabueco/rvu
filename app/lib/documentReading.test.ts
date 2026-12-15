import { describe, expect, it } from 'vitest'
import {
  clampedReading,
  DEFAULT_DOCUMENT_READING,
  shownReading,
  storedReading,
  type DocumentReading,
} from './documentReading'

const app = { contentTextSize: 16, contentMaxWidth: 900 }

describe('shownReading', () => {
  it('takes the apps text size and width where none is set', () => {
    const shown = shownReading(DEFAULT_DOCUMENT_READING, app)

    expect(shown).toMatchObject({ textSize: 16, maxWidth: 900, lineSpacing: 1.75 })
  })

  it('prefers the set text size and width', () => {
    const shown = shownReading({ ...DEFAULT_DOCUMENT_READING, textSize: 18, maxWidth: 700 }, app)

    expect(shown).toMatchObject({ textSize: 18, maxWidth: 700 })
  })

  it('turns a font choice into a font family', () => {
    const reading: DocumentReading = {
      ...DEFAULT_DOCUMENT_READING,
      bodyFont: 'serif',
      headingFont: { name: 'Iowan Old Style' },
    }

    const shown = shownReading(reading, app)

    expect(shown.bodyFont).toBe('var(--font-serif)')
    expect(shown.headingFont).toBe("'Iowan Old Style', var(--font-sans)")
    expect(shownReading({ ...reading, bodyFont: 'mono' }, app).bodyFont).toBe('var(--font-mono)')
    expect(shownReading(DEFAULT_DOCUMENT_READING, app).bodyFont).toBe('var(--font-sans)')
  })
})

describe('storedReading', () => {
  it('fills what an older save lacks', () => {
    expect(storedReading({ lineSpacing: 2 })).toEqual({ ...DEFAULT_DOCUMENT_READING, lineSpacing: 2 })
    expect(storedReading(null)).toEqual(DEFAULT_DOCUMENT_READING)
  })
})

describe('clampedReading', () => {
  it('keeps set values in range and leaves unset ones unset', () => {
    const clamped = clampedReading({ ...DEFAULT_DOCUMENT_READING, textSize: 40, maxWidth: 10, lineSpacing: 9 })

    expect(clamped).toMatchObject({ textSize: 20, maxWidth: 400, lineSpacing: 2.4 })
    expect(clampedReading(DEFAULT_DOCUMENT_READING)).toEqual(DEFAULT_DOCUMENT_READING)
  })
})
