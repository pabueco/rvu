/** A stretch of a document's markdown source, as JS string offsets. */
export interface SourceRange {
  start: number
  end: number
}

/** Inline code shows a line break in its source as a space. */
const isSame = (shown: string, source: string) => shown === source || (shown === ' ' && source === '\n')

/**
 * For each index into `value`, and its end, the index into `source` it came from. `value` is `source` with markup
 * taken out, so each character is the next equal one in the source.
 */
export function alignToSource(value: string, source: string): number[] {
  const aligned: number[] = []
  let next = 0

  for (const character of value.split('')) {
    let found = next
    while (found < source.length && !isSame(character, source.charAt(found))) found++

    // Written differently in the source, as `&lt;` for `<`: it takes no room, and the next character goes on from here.
    if (found === source.length) {
      aligned.push(next)
      continue
    }
    aligned.push(found)
    next = found + 1
  }

  return [...aligned, next]
}

/** Where a range starting at a text index starts in the source. */
export const sourceStartAt = (aligned: number[], index: number): number => aligned[index]!

/** Where a range ending before a text index ends in the source: right after its last character. */
export const sourceEndAt = (aligned: number[], index: number): number =>
  index === 0 ? aligned[0]! : aligned[index - 1]! + 1

/** The source of the text between two indexes, with the backslash when it starts at an escaped character. */
export function sourceBetween(aligned: number[], source: string, from: number, to: number): SourceRange {
  const start = sourceStartAt(aligned, from)
  const isEscaped = start > sourceEndAt(aligned, from) && source.charAt(start - 1) === '\\'

  return { start: isEscaped ? start - 1 : start, end: sourceEndAt(aligned, to) }
}

/** The first text index that comes from a source offset or after it. */
export function valueIndexAt(aligned: number[], offset: number): number {
  const index = aligned.findIndex(source => source >= offset)
  return index === -1 ? aligned.length - 1 : index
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
