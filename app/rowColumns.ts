/**
 * The columns every row on the Dashboard and the Stack tab shares, so a stack, its PRs
 * and a PR on its own line up: chevron, glyph, what it is, its status, the strip or the
 * reviewers, the people, signals, size, needs-you badge and when it last changed. The
 * title stops growing where most titles end, so the status follows it closely. Room
 * left goes two thirds to the strip, which a long stack fills, and a third to the
 * status; rows that line up must be as wide.
 */
export const ROW_COLUMNS = 'grid grid-cols-[16px_16px_minmax(0,28rem)_minmax(9rem,1fr)_minmax(160px,2fr)_140px_72px_80px_24px_36px] items-center gap-x-3 px-2'

/** A row's height, `h-13`, which a stack's rail is drawn from. */
export const ROW_HEIGHT = 52

/** Where a row's glyph is centered: past the padding, the chevron and a gap, then half a glyph. */
export const GLYPH_X = 8 + 16 + 12 + 7

/** How far right a side branch goes per level. */
export const LANE = 14
