export type Version = 'base' | 'head'

export interface RegionInput {
  path: string
  at: Version
  start: number
  end: number
  firstLine: string
  role: string
}

export interface Region extends RegionInput {
  commit: string
  changed: boolean
}

/** What a region is checked against: the file's text at its version, and the PR's changed lines in it. */
export interface RegionSource {
  text: string | null
  commit: string
  changed: ReadonlySet<number>
}

export type RegionCheck = { ok: true; region: Region; note: string | null } | { ok: false; error: string }

export const MAX_REGION_LINES = 80
export const FIRST_LINE_SEARCH = 30

const squash = (line: string) => line.replace(/\s+/g, '')

export function checkRegion(input: RegionInput, source: RegionSource): RegionCheck {
  const { path, at, start, end } = input
  if (source.text === null) return refuse(`\`${path}\` doesn't exist at ${at}.`)
  if (source.text.includes('\0')) return refuse(`\`${path}\` is binary; point at text files.`)

  const length = end - start + 1
  if (length > MAX_REGION_LINES) {
    return refuse(
      `Lines ${start}–${end} are ${length} lines; a region is at most ${MAX_REGION_LINES}. Point at the lines that matter.`,
    )
  }

  const lines = source.text.replace(/\n$/, '').split('\n')
  if (!isInside(lines, start, end)) return refuse(outsideError(input, lines.length))

  const first = squash(input.firstLine)
  if (squash(lines[start - 1] ?? '') === first) return accept(input, source, null)

  const found = linesNear(lines, start).filter(line => squash(lines[line - 1] ?? '') === first)
  const near = `\`${input.firstLine.trim()}\``
  const where = `Line ${start} of \`${path}\` at ${at} is \`${(lines[start - 1] ?? '').trim()}\``
  if (found.length === 0) return refuse(`${where}, and ${near} isn't within ${FIRST_LINE_SEARCH} lines of it.`)
  if (found.length > 1)
    return refuse(`${where}, and ${near} is on more than one line within ${FIRST_LINE_SEARCH} lines of it.`)

  const moved = { ...input, start: found[0] as number, end: (found[0] as number) + length - 1 }
  if (!isInside(lines, moved.start, moved.end)) return refuse(outsideError(moved, lines.length))

  return accept(moved, source, `firstLine of \`${path}\` is at ${moved.start}, not ${start}: corrected.`)
}

const refuse = (error: string): RegionCheck => ({ ok: false, error })

function accept(input: RegionInput, source: RegionSource, note: string | null): RegionCheck {
  let changed = false
  for (let line = input.start; line <= input.end; line++) changed ||= source.changed.has(line)

  return { ok: true, region: { ...input, commit: source.commit, changed }, note }
}

const isInside = (lines: string[], start: number, end: number) => start >= 1 && end >= start && end <= lines.length

const outsideError = ({ path, at, start, end }: RegionInput, lineCount: number) =>
  `Lines ${start}–${end} aren't all in \`${path}\` at ${at}, which has ${lineCount} lines.`

/** The line numbers within the search distance of `line`, that are in the file. */
function linesNear(lines: string[], line: number): number[] {
  const from = Math.max(1, line - FIRST_LINE_SEARCH)
  const to = Math.min(lines.length, line + FIRST_LINE_SEARCH)

  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}
