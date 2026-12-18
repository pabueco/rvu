import type { CommentPlace, DiffSide, ThreadRecord } from './types'

/** Lines of a file, both ends included. */
export interface LineSpan {
  start: number
  end: number
}

/** A file's lines. A final newline ends the last one, it doesn't start another. */
export const fileLines = (text: string): string[] => text.replace(/\r?\n$/, '').split(/\r?\n/)

/** These lines of a file, as far as it has them. */
export const linesIn = (text: string, { start, end }: LineSpan): string[] => fileLines(text).slice(start - 1, end)

/** The lines a thread is about. GitHub leaves out the start for one line, and both for a whole file. */
export function lineSpan(range: ThreadRecord['lineRange']): LineSpan | null {
  if (!range?.end) return null
  return { start: range.start ?? range.end, end: range.end }
}

/** A path's last part. */
export const fileName = (path: string): string => path.split('/').pop() ?? path

/** How the lines are shown: `L17`, or `L17–22`. */
export function lineLabel(span: LineSpan): string {
  return span.start === span.end ? `L${span.end}` : `L${span.start}–${span.end}`
}

/** A path with its lines as editors and command lines take them: `a/b.ts:17`, or `a/b.ts:17-22`. */
export function pathWithLines(path: string, span: LineSpan | null): string {
  if (!span) return path
  return span.start === span.end ? `${path}:${span.end}` : `${path}:${span.start}-${span.end}`
}

/** Records stored before sides were read are about lines on the new side, as nearly every thread is. */
export function placeOf(
  thread: Pick<ThreadRecord, 'kind' | 'place' | 'lineRange' | 'isOutdated'>,
): CommentPlace | null {
  if (thread.kind !== 'code') return null
  if (thread.place !== undefined) return thread.place
  if (thread.isOutdated) return null
  const span = lineSpan(thread.lineRange)
  if (!span) return { subject: 'file' }
  return { subject: 'lines', side: 'new', startSide: 'new', ...span }
}

/** A line on one side of a diff. */
export interface SideLine {
  side: DiffSide
  line: number
}

/** Lines on one side of a diff. */
export interface SideLines extends LineSpan {
  side: DiffSide
}

/**
 * The lines a place covers. A range that starts on the other side is taken as its last line,
 * as numbers on two sides can't be put in order.
 */
export function sideLines(place: CommentPlace | null): SideLines | null {
  if (place?.subject !== 'lines') return null
  const start = place.startSide === place.side ? place.start : place.end
  return { side: place.side, start, end: place.end }
}

/**
 * The lines a thread is about, as its hunk numbers them. The hunk stays as it was at the first
 * comment, while the thread's own lines move with later commits.
 */
export function linesInHunk(thread: Pick<ThreadRecord, 'lineRange' | 'originalRange'>): SideLines | null {
  if (thread.originalRange) return { side: 'new', ...thread.originalRange }

  const span = lineSpan(thread.lineRange)
  // Null says the lines aren't on the new side. Records stored before it was read lack it.
  return span && { side: thread.originalRange === null ? 'old' : 'new', ...span }
}

/** `File`, `Line 165`, `Lines 64–65` or `Line 26 (old)`. */
export function placeLabel(place: CommentPlace | null): string {
  if (!place) return 'Outdated'
  const span = sideLines(place)
  if (!span) return 'File'
  const lines = span.start === span.end ? `Line ${span.end}` : `Lines ${span.start}–${span.end}`
  return span.side === 'old' ? `${lines} (old)` : lines
}
