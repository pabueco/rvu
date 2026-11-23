import type { ThreadRecord } from './types'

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
