export interface SizeRange {
  min: number
  max: number
  step: number
  default: number
}

/** The whole window, in percent. Whole numbers, so stepping can't drift like 1.1 + 0.1 does. */
export const UI_ZOOM: SizeRange = { min: 70, max: 150, step: 10, default: 100 }

/** Thread text, code and the editors, in pixels. */
export const CONTENT_TEXT_SIZE: SizeRange = { min: 11, max: 20, step: 1, default: 16 }

/** The widest a thread's messages and its reply box get, in pixels. */
export const CONTENT_MAX_WIDTH: SizeRange = { min: 400, max: 2000, step: 50, default: 900 }

/** The space between the lines of a document, as a multiple of its text size. */
export const LINE_SPACING: SizeRange = { min: 1.2, max: 2.4, step: 0.05, default: 1.75 }

/** The widest an image in a comment gets, in pixels. */
export const IMAGE_MAX_WIDTH: SizeRange = { min: 200, max: 2000, step: 50, default: 750 }

export function clampSize(value: number, { min, max }: SizeRange): number {
  return Math.min(max, Math.max(min, value))
}
