import { linesIn, type SideLines } from './codeLocation'
import type { DiffSide } from './types'

export interface DiffLine {
  type: 'hunk' | 'context' | 'add' | 'del'
  text: string
  oldLine: number | null
  newLine: number | null
}

const HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

export function parseDiffHunk(hunk: string | null | undefined): DiffLine[] {
  if (!hunk) return []
  const lines: DiffLine[] = []
  let oldLine = 0
  let newLine = 0
  for (const raw of hunk.replace(/\r\n/g, '\n').split('\n')) {
    const header = raw.match(HEADER)
    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      lines.push({ type: 'hunk', text: raw, oldLine: null, newLine: null })
    } else if (raw.startsWith('+')) {
      lines.push({ type: 'add', text: raw.slice(1), oldLine: null, newLine: newLine++ })
    } else if (raw.startsWith('-')) {
      lines.push({ type: 'del', text: raw.slice(1), oldLine: oldLine++, newLine: null })
    } else if (raw.startsWith('\\')) {
      // "\ No newline at end of file" isn't a line of the file.
      continue
    } else {
      lines.push({ type: 'context', text: raw.slice(1), oldLine: oldLine++, newLine: newLine++ })
    }
  }
  return lines
}

/** Whether a hunk is from a file the change adds, whose old side is empty. */
export function isNewFileHunk(hunk: string): boolean {
  return /^@@ -0,0 /.test(hunk)
}

/** The lines a thread talks about, which GitHub puts at the end of its hunk. */
export function lastLines(lines: DiffLine[], count: number): DiffLine[] {
  const body = lines.filter(l => l.type !== 'hunk')
  return body.slice(Math.max(0, body.length - count))
}

function isWithin(line: DiffLine, { side, start, end }: SideLines): boolean {
  const number = side === 'new' ? line.newLine : line.oldLine
  return number !== null && number >= start && number <= end
}

/** The text of these lines, as far as the hunks have them. */
export function textWithin(hunks: string | null, lines: SideLines): string[] {
  return parseDiffHunk(hunks)
    .filter(line => isWithin(line, lines))
    .map(line => line.text)
}

/**
 * The last `count` lines of a hunk, or more where `lines` start further up, as a hunk of their
 * own. Its header counts only what's kept, so a renderer numbers the lines as the full hunk does.
 */
export function tailHunk(hunk: string, count: number, lines: SideLines | null = null): string {
  const body = parseDiffHunk(hunk).filter(l => l.type !== 'hunk')
  const first = lines ? body.findIndex(line => isWithin(line, lines)) : -1
  const countFromFirst = first === -1 ? 0 : body.length - first

  return asHunk(lastLines(body, Math.max(count, countFromFirst)))
}

/** The first `count` body lines, renumbered: the start of a change, where the tail is the start of nothing. */
export function headHunk(hunk: string, count: number): string {
  let left = count
  const kept = splitHunks(parseDiffHunk(hunk)).map(({ lines }) => {
    const first = lines.slice(0, left)
    left -= first.length
    return asHunk(first)
  })

  return kept.filter(Boolean).join('\n')
}

function asHunk(lines: DiffLine[]): string {
  const first = lines[0]
  if (!first) return ''
  const oldCount = lines.filter(l => l.type !== 'add').length
  const newCount = lines.filter(l => l.type !== 'del').length
  // A line on one side only says nothing about where the other side is.
  const oldStart = first.oldLine ?? lines.find(l => l.oldLine !== null)?.oldLine ?? 1
  const newStart = first.newLine ?? lines.find(l => l.newLine !== null)?.newLine ?? 1
  const sign = { hunk: '', context: ' ', add: '+', del: '-' }
  const body = lines.map(l => sign[l.type] + l.text)
  return [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...body].join('\n')
}

/** Lines start..end of a text as a hunk of context lines, for drawing unchanged code. */
export function contextHunk(text: string, start: number, end: number): string {
  const lines = linesIn(text, { start, end }).map((line, i): DiffLine => ({
    type: 'context',
    text: line,
    oldLine: start + i,
    newLine: start + i,
  }))

  return asHunk(lines)
}

/**
 * The patch's lines on `side` within start..end, with the removed or added lines between them, as hunks.
 * Null when none fall inside.
 */
export function clipPatch(patch: string, side: DiffSide, start: number, end: number): string | null {
  const isInside = (line: DiffLine) => isWithin(line, { side, start, end })

  const clipped = splitHunks(parseDiffHunk(patch)).flatMap(({ lines: hunk }) => {
    const first = hunk.findIndex(isInside)
    const last = hunk.findLastIndex(isInside)
    return first === -1 ? [] : [asHunk(hunk.slice(first, last + 1))]
  })

  return clipped.length > 0 ? clipped.join('\n') : null
}

/** The same, and null too when the patch changes none of those lines. */
export function clipChanges(patch: string, side: DiffSide, start: number, end: number): string | null {
  const clipped = clipPatch(patch, side, start, end)
  return parseDiffHunk(clipped).some(line => line.type === 'add' || line.type === 'del') ? clipped : null
}

/** The patch's lines, hunk by hunk, each with the text of its `@@` line. */
export function splitHunks(lines: DiffLine[]): { header: string; lines: DiffLine[] }[] {
  const hunks: { header: string; lines: DiffLine[] }[] = []

  for (const line of lines) {
    if (line.type === 'hunk') hunks.push({ header: line.text, lines: [] })
    else hunks.at(-1)?.lines.push(line)
  }

  return hunks
}
