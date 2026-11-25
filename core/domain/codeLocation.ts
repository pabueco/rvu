import type { CommentPlace, ThreadRecord } from './types'

/** Lines of a file, both ends included. */
export interface LineSpan {
  start: number
  end: number
}

/** The lines a thread is about. GitHub leaves out the start for one line, and both for a whole file. */
export function lineSpan(range: ThreadRecord['lineRange']): LineSpan | null {
  if (!range?.end) return null
  return { start: range.start ?? range.end, end: range.end }
}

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

/** `File`, `Line 165`, `Lines 64–65` or `Line 26 (old)`. */
export function placeLabel(place: CommentPlace | null): string {
  if (!place) return 'Outdated'
  if (place.subject === 'file') return 'File'
  const lines = place.start === place.end ? `Line ${place.end}` : `Lines ${place.start}–${place.end}`
  return place.side === 'old' ? `${lines} (old)` : lines
}
