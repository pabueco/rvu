/**
 * The columns every row on the Overview and a stack page's PRs tab shares, so a stack, its PRs
 * and a PR on its own line up: checkbox or chevron, glyph or icon, title, status, the three
 * status bars (`STEP_BARS`), threads, size and time. The title takes the room left, and the
 * status stops growing where most sentences end; rows that line up must be as wide.
 *
 * Below 64rem, measured on the nearest `@container` (the page), the size goes, so the title
 * keeps its room. The bars and threads stay, as they're the point. Its cell takes `WIDE_ONLY`.
 */
export const ROW_COLUMNS = [
  'grid items-center gap-x-3 px-2',
  'grid-cols-[16px_16px_minmax(12rem,1fr)_minmax(9rem,15rem)_168px_76px_40px]',
  '@5xl:grid-cols-[16px_16px_minmax(12rem,1fr)_minmax(9rem,15rem)_168px_76px_104px_40px]',
].join(' ')

/** The status bars side by side: 52px wide and 6px apart, so their grid column is `168px`. */
export const STEP_BARS = 'flex gap-1.5'

/** One status bar's width. */
export const STEP_BAR = 'w-13'

/** A cell only wide rows have, see `ROW_COLUMNS`. */
export const WIDE_ONLY = 'hidden @5xl:flex'

/** A row's height, `h-13`, which a stack's rail is drawn from. */
export const ROW_HEIGHT = 52

/** Where a row's glyph is centered: past the padding, the chevron and a gap, then half a glyph. */
export const GLYPH_X = 8 + 16 + 12 + 7

/**
 * Rows draw their 14px glyphs at 16px, filling their column, as two lines of text sit beside
 * them. Scaled rather than resized, so the glyph's box, which `GLYPH_X` and a stack's rail are
 * measured from, stays put, and the glyph keeps its size everywhere else.
 */
export const ROW_GLYPH = 'scale-[calc(16/14)]'

/** How far right a side branch goes per level. */
export const LANE = 14
