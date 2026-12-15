/** A stretch of a document's markdown source, as JS string offsets. */
export interface SourceRange {
  start: number
  end: number
}

/** Inline code shows a line break in its source as a space. */
const isSame = (shown: string, source: string) => shown === source || (shown === ' ' && source === '\n')

/** An entity such as `&lt;` at the start of a text, which is shown as one character. */
const ENTITY = /^&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i

/** The source of one shown character. */
function sourceOf(value: string, index: number, source: string, from: number): SourceRange | null {
  for (let at = from; at < source.length; at++) {
    const entity = source.charAt(at) === '&' ? ENTITY.exec(source.slice(at))?.[0] : undefined
    // Code and unknown entities are shown as they're written.
    if (entity && !value.startsWith(entity, index)) return { start: at, end: at + entity.length }
    if (isSame(value.charAt(index), source.charAt(at))) return { start: at, end: at + 1 }
  }
  return null
}

/**
 * For each character of `value`, the piece of `source` it came from. `value` is `source` with markup taken out, so
 * each character is the next equal one in the source, or the next entity.
 */
export function alignToSource(value: string, source: string): SourceRange[] {
  const aligned: SourceRange[] = []
  let next = 0

  for (let index = 0; index < value.length; index++) {
    // One that isn't in the source, as the second half of an entity's emoji, takes no room there.
    const found = sourceOf(value, index, source, next) ?? { start: next, end: next }
    aligned.push(found)
    next = found.end
  }

  return aligned
}

/** Where a range starting at a text index starts in the source. */
export const sourceStartAt = (aligned: SourceRange[], index: number): number =>
  aligned[index]?.start ?? aligned.at(-1)?.end ?? 0

/** Where a range ending before a text index ends in the source: right after its last character. */
export const sourceEndAt = (aligned: SourceRange[], index: number): number =>
  index === 0 ? sourceStartAt(aligned, 0) : aligned[index - 1]!.end

/** The source of the text between two indexes, with the backslash when it starts at an escaped character. */
export function sourceBetween(aligned: SourceRange[], source: string, from: number, to: number): SourceRange {
  const start = sourceStartAt(aligned, from)
  const isEscaped = start > sourceEndAt(aligned, from) && source.charAt(start - 1) === '\\'

  return { start: isEscaped ? start - 1 : start, end: sourceEndAt(aligned, to) }
}

/** The first text index that comes from a source offset or after it. */
export function valueIndexAt(aligned: SourceRange[], offset: number): number {
  const index = aligned.findIndex(source => source.start >= offset)
  return index === -1 ? aligned.length : index
}

/** The 1-based line an offset is on. */
export const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length

const BLANK_LINES = /\n[ \t]*\n/

/** The paragraph around an offset: the source between the blank lines before and after it. */
export function blockAround(text: string, offset: number): string {
  const before = text.slice(0, offset).split(BLANK_LINES).at(-1) ?? ''
  const after = text.slice(offset).split(BLANK_LINES)[0] ?? ''

  return (before + after).trim()
}
