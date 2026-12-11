import { GLYPH_X, LANE, ROW_HEIGHT } from '~/lib/rowColumns'

// Where a stack's marks and lines go, in pixels. Parameter types name only what is read,
// so callers pass their full PRs and tests pass bare keys.

interface Keyed {
  pr: { key: string }
}

/** One glyph in a strip, or several in a row with the same status. */
export type Mark<P extends Keyed> = { kind: 'pr'; pr: P } | { kind: 'run'; prs: P[] }

export interface Placed<P extends Keyed> {
  mark: Mark<P>
  key: string
  left: number
  width: number
  row: number
}

export interface PlacedStrip<P extends Keyed> {
  placed: Placed<P>[]
  mainMarks: Placed<P>[]
  /** Each side branch's parent, then its marks. */
  sides: Placed<P>[][]
  /** The row the main line sits in: below the side branches, when there are any. */
  mainRow: 1 | 2
  width: number
}

// Strip

const SLOT = 14
const ROW = 16
const ROW_GAP = 4
/** How far a line stays clear of a mark, enough to clear the current PR's ring. */
const CLEAR = 2
/** Every line between two marks is this long, however wide they are, so none shrinks out of sight. */
const LINE = 4
const GAP = CLEAR + LINE + CLEAR
export const STRIP_TRUNK = 8
/** A run's pill: its border, padding and glyph, then a tabular digit at `text-xs`. */
const RUN_BASE = 22
const DIGIT = 7

/** The trunk sits centered in the first slot. */
export const STRIP_TRUNK_X = SLOT / 2
const FIRST_LEFT = STRIP_TRUNK_X + STRIP_TRUNK / 2 + GAP

export const STRIP_MARK_HEIGHT = ROW

export const prsOf = <P extends Keyed>(mark: Mark<P>): P[] => (mark.kind === 'pr' ? [mark.pr] : mark.prs)

export const widthOf = <P extends Keyed>(mark: Mark<P>) =>
  mark.kind === 'pr' ? SLOT : RUN_BASE + String(mark.prs.length).length * DIGIT

const centerX = (placed: Placed<Keyed>) => placed.left + placed.width / 2

export const stripRowTop = (row: number) => (row - 1) * (ROW + ROW_GAP)

export const stripRowY = (row: number) => stripRowTop(row) + ROW / 2

export const stripHeight = (mainRow: number) => mainRow * ROW + (mainRow - 1) * ROW_GAP

/** Main line first, trunk to tip, then each side branch to the right of the PR it starts at. */
export function placeStrip<P extends Keyed>(layout: {
  main: Mark<P>[]
  branches: { parentKey: string; marks: Mark<P>[] }[]
}): PlacedStrip<P> {
  const { main, branches } = layout
  const mainRow = branches.length ? 2 : 1

  const place = (mark: Mark<P>, left: number, row: number): Placed<P> => ({
    mark,
    key: prsOf(mark)[0]!.pr.key,
    left,
    width: widthOf(mark),
    row,
  })
  const after = (placed: Placed<P>) => placed.left + placed.width + GAP

  const placed: Placed<P>[] = []
  const markOf = new Map<string, Placed<P>>()
  let left = FIRST_LEFT
  for (const mark of main) {
    const item = place(mark, left, mainRow)
    placed.push(item)
    for (const member of prsOf(mark)) markOf.set(member.pr.key, item)
    left = after(item)
  }
  const mainMarks = [...placed]

  const sides: Placed<P>[][] = []
  let branchEnd = 0
  for (const branch of branches) {
    const parent = markOf.get(branch.parentKey)
    let next = Math.max(parent ? after(parent) : FIRST_LEFT, branchEnd)
    const marks = branch.marks.map(mark => {
      const item = place(mark, next, 1)
      next = after(item)
      return item
    })
    branchEnd = next
    placed.push(...marks)
    if (parent) sides.push([parent, ...marks])
  }

  const width = Math.max(SLOT, ...placed.map(item => item.left + item.width))
  return { placed, mainMarks, sides, mainRow, width }
}

/** Line segments between neighbouring marks, so no line runs under a glyph. */
export function stripPaths({ mainMarks, sides, mainRow }: PlacedStrip<Keyed>): string[] {
  const segments: string[] = []
  let fromX = STRIP_TRUNK_X + STRIP_TRUNK / 2 + CLEAR
  for (const mark of mainMarks) {
    segments.push(`M${fromX} ${stripRowY(mainRow)} H${mark.left - CLEAR}`)
    fromX = mark.left + mark.width + CLEAR
  }
  for (const [parent, ...marks] of sides) {
    const first = marks[0]!
    const x = centerX(parent!)
    // Up out of the parent, then along to the first mark of the branch.
    segments.push(
      `M${x} ${stripRowY(mainRow) - SLOT / 2 - CLEAR} C${x} ${stripRowY(1)} ${x} ${stripRowY(1)} ${first.left - CLEAR} ${stripRowY(1)}`,
    )
    marks.slice(1).forEach((mark, i) => {
      segments.push(`M${marks[i]!.left + marks[i]!.width + CLEAR} ${stripRowY(1)} H${mark.left - CLEAR}`)
    })
  }
  return segments
}

// PR list rail

const RAIL_TRUNK = 24
/** How far a rail line stays clear of a glyph's center: past a row's 16px glyph, then 2px. */
const RAIL_CLEAR = 10

export const laneX = (depth: number) => GLYPH_X + depth * LANE

export const rowY = (index: number) => index * ROW_HEIGHT + ROW_HEIGHT / 2

interface RailMember extends Keyed {
  parentKey: string | null
  branchDepth: number
}

/**
 * A stack's PRs, top first, joined on a rail: each to its parent, or else down to the trunk.
 * `fromAbove`, when a row above heads the list, raises the rail to that row's glyph from the
 * top of the main line, passing any side branch above it.
 */
export function railGeometry(members: RailMember[], { fromAbove = false }: { fromAbove?: boolean } = {}) {
  const railWidth = laneX(Math.max(0, ...members.map(member => member.branchDepth))) + 12
  const trunkY = members.length * ROW_HEIGHT + RAIL_TRUNK / 2

  const index = new Map(members.map((member, i) => [member.pr.key, i]))
  const paths: string[] = []

  const mainTop = members.findIndex(member => member.branchDepth === 0)
  if (fromAbove && mainTop !== -1) {
    paths.push(`M${laneX(0)} ${-ROW_HEIGHT / 2 + RAIL_CLEAR} V${rowY(mainTop) - RAIL_CLEAR}`)
  }

  members.forEach((member, i) => {
    const parentIndex = member.parentKey ? index.get(member.parentKey) : undefined
    const x = laneX(member.branchDepth)
    const from = rowY(i) + RAIL_CLEAR
    if (parentIndex === undefined) {
      paths.push(`M${x} ${from} V${trunkY - 5}`)
      return
    }
    const parentX = laneX(members[parentIndex]!.branchDepth)
    const to = rowY(parentIndex) - RAIL_CLEAR
    if (parentX === x) paths.push(`M${x} ${from} V${to}`)
    else paths.push(`M${x} ${from} V${to - 12} C${x} ${to - 2} ${parentX} ${to - 8} ${parentX} ${to}`)
  })

  return { railWidth, trunkY, paths }
}
