import type { CommentPlacement } from './codeDisplay'
import { clampSize, CONTENT_MAX_WIDTH, CONTENT_TEXT_SIZE, LINE_SPACING } from './displaySize'

export type FontChoice = 'sans' | 'serif' | 'mono' | { name: string }

/** What a font picker shows as picked: one of the app's fonts, or one by name. */
export type FontKind = 'sans' | 'serif' | 'mono' | 'named'

export function fontKind(font: FontChoice): FontKind {
  return typeof font === 'object' ? 'named' : font
}

/** The font a picked kind stands for. A named font starts empty, and keeps its name while it stays picked. */
export function fontOfKind(kind: FontKind, current: FontChoice): FontChoice {
  if (kind !== 'named') return kind
  return typeof current === 'object' ? current : { name: '' }
}

/** How documents read. An unset text size or width follows the app's. */
export interface DocumentReading {
  textSize: number | null
  maxWidth: number | null
  lineSpacing: number
  bodyFont: FontChoice
  headingFont: FontChoice
  /** Where the comments sit. */
  comments: CommentPlacement
}

export const DEFAULT_DOCUMENT_READING: DocumentReading = {
  textSize: null,
  maxWidth: null,
  lineSpacing: LINE_SPACING.default,
  bodyFont: 'sans',
  headingFont: 'sans',
  comments: 'auto',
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
    lineSpacing: onSpacingStep(clampSize(reading.lineSpacing, LINE_SPACING)),
  }
}

/** On the stepper's grid, so 1.35 + 0.05 is saved as 1.4 and not 1.4000000000000001. */
function onSpacingStep(spacing: number): number {
  const steps = Math.round(spacing / LINE_SPACING.step)
  return Number((steps * LINE_SPACING.step).toFixed(2))
}
