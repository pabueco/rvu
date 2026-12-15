import { clampSize, CONTENT_MAX_WIDTH, CONTENT_TEXT_SIZE, LINE_SPACING } from './displaySize'

export type FontChoice = 'sans' | 'serif' | 'mono' | { name: string }

/** How documents read. An unset text size or width follows the app's. */
export interface DocumentReading {
  textSize: number | null
  maxWidth: number | null
  lineSpacing: number
  bodyFont: FontChoice
  headingFont: FontChoice
}

export const DEFAULT_DOCUMENT_READING: DocumentReading = {
  textSize: null,
  maxWidth: null,
  lineSpacing: LINE_SPACING.default,
  bodyFont: 'sans',
  headingFont: 'sans',
}

/** The reading settings as the reader shows them, ready for CSS. */
export interface ShownReading {
  textSize: number
  maxWidth: number
  lineSpacing: number
  bodyFont: string
  headingFont: string
}

export function shownReading(
  reading: DocumentReading,
  app: { contentTextSize: number; contentMaxWidth: number },
): ShownReading {
  return {
    textSize: reading.textSize ?? app.contentTextSize,
    maxWidth: reading.maxWidth ?? app.contentMaxWidth,
    lineSpacing: reading.lineSpacing,
    bodyFont: fontFamily(reading.bodyFont),
    headingFont: fontFamily(reading.headingFont),
  }
}

function fontFamily(font: FontChoice): string {
  if (typeof font === 'object') return `'${font.name}', var(--font-sans)`
  return `var(--font-${font})`
}

/** Settings added later fall back to their defaults. */
export function storedReading(stored: Partial<DocumentReading> | null): DocumentReading {
  return { ...DEFAULT_DOCUMENT_READING, ...stored }
}

export function clampedReading(reading: DocumentReading): DocumentReading {
  return {
    ...reading,
    textSize: reading.textSize === null ? null : clampSize(reading.textSize, CONTENT_TEXT_SIZE),
    maxWidth: reading.maxWidth === null ? null : clampSize(reading.maxWidth, CONTENT_MAX_WIDTH),
    lineSpacing: clampSize(reading.lineSpacing, LINE_SPACING),
  }
}
