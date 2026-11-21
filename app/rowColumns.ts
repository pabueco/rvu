/**
 * The columns every row on the Dashboard and the Stack tab shares, so a stack, its PRs
 * and a PR on its own line up: chevron, glyph, what it is, its status, the strip or the
 * reviewers, the people, signals, size, needs-you badge and when it last changed. The
 * title stops growing where most titles end, so the status follows it closely. Room
 * left is shared evenly by the status and the strip; rows that line up must be as wide.
 *
 * Below 64rem, measured on the nearest `@container` (the page), the strip or reviewers
 * and the size go, so the title keeps its room. Their cells take `WIDE_ONLY`.
 */
export const ROW_COLUMNS = [
  'grid items-center gap-x-3 px-2',
  'grid-cols-[16px_16px_minmax(12rem,28rem)_minmax(9rem,1fr)_140px_72px_24px_36px]',
  '@5xl:grid-cols-[16px_16px_minmax(12rem,28rem)_minmax(9rem,1fr)_minmax(160px,1fr)_140px_72px_80px_24px_36px]',
].join(' ')

/** A cell only wide rows have, see `ROW_COLUMNS`. */
export const WIDE_ONLY = 'hidden @5xl:flex'

/** A row's height, `h-13`, which a stack's rail is drawn from. */
export const ROW_HEIGHT = 52

/** Where a row's glyph is centered: past the padding, the chevron and a gap, then half a glyph. */
export const GLYPH_X = 8 + 16 + 12 + 7

/** How far right a side branch goes per level. */
export const LANE = 14
