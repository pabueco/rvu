/** What counts as a match: the whole term only between word edges, and its case exactly. */
export interface MatchOptions {
  wholeWord: boolean
  matchCase: boolean
}

/** How ⌘F matches. */
export const FIND_OPTIONS: MatchOptions = { wholeWord: false, matchCase: false }

export interface Span {
  start: number
  end: number
}

/** A line holding matches: 1-based, with the spans relative to the line. */
export interface LineMatch {
  line: number
  text: string
  spans: Span[]
}

const WORD_CHARACTER = /\w/

const escaped = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The term as a literal pattern. Whole word bounds only an edge where the term itself has a
 * word character, so `?.` still finds `a?.b`. Null for a blank term.
 */
export function textMatcher(term: string, { wholeWord, matchCase }: MatchOptions): RegExp | null {
  const literal = term.trim()
  if (!literal) return null

  const before = wholeWord && WORD_CHARACTER.test(literal[0]!) ? '\\b' : ''
  const after = wholeWord && WORD_CHARACTER.test(literal.at(-1)!) ? '\\b' : ''

  return new RegExp(`${before}${escaped(literal)}${after}`, matchCase ? 'g' : 'gi')
}

export function matchSpans(text: string, matcher: RegExp): Span[] {
  const spans: Span[] = []
  matcher.lastIndex = 0

  for (let found = matcher.exec(text); found; found = matcher.exec(text)) {
    spans.push({ start: found.index, end: found.index + found[0].length })
  }

  return spans
}

/** One pass over the whole text: line numbers come from where the matches fall, without splitting it first. */
export function matchLines(text: string, matcher: RegExp): LineMatch[] {
  const lines: LineMatch[] = []
  let line = 1
  let lineStart = 0
  let lineEnd = lineEndFrom(text, 0)

  for (const { start, end } of matchSpans(text, matcher)) {
    while (lineEnd < start) {
      line += 1
      lineStart = lineEnd + 1
      lineEnd = lineEndFrom(text, lineStart)
    }

    const span = { start: start - lineStart, end: end - lineStart }
    const current = lines.at(-1)
    if (current?.line === line) current.spans.push(span)
    else lines.push({ line, text: text.slice(lineStart, lineEnd).replace(/\r$/, ''), spans: [span] })
  }

  return lines
}

function lineEndFrom(text: string, from: number): number {
  const newline = text.indexOf('\n', from)
  return newline === -1 ? text.length : newline
}
