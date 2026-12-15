import { inDocumentOrder, type CommentPlace, type DocumentComment } from './comments'
import { lineAt } from './sourceText'

/** A longer quote is named by its first and last words. */
const MAX_QUOTED_WORDS = 10
const FIRST_WORDS = 4
const LAST_WORDS = 6
/** A longer range quotes only its first and last line. */
const MAX_QUOTED_LINES = 3

const wordsOf = (line: string) => line.trim().split(/\s+/)

function nameWords(quote: string): string {
  const lines = quote.split('\n')
  if (lines.length === 1 && wordsOf(quote).length <= MAX_QUOTED_WORDS) return `“${quote}”`

  const first = wordsOf(lines[0]!).slice(0, FIRST_WORDS).join(' ')
  const last = wordsOf(lines.at(-1)!).slice(-LAST_WORDS).join(' ')
  return `from “${first}” to “${last}”`
}

const linesOf = (text: string, place: CommentPlace) => ({
  first: lineAt(text, place.start),
  last: lineAt(text, place.end),
})

function namePlace(text: string, place: CommentPlace): string {
  const { first, last } = linesOf(text, place)
  const lines = first === last ? `line ${first}` : `lines ${first}–${last}`

  return `${lines}, ${nameWords(place.quote)}`
}

/** The source lines the places are on, each one once. */
function quoteLines(text: string, places: CommentPlace[]): string[] {
  const source = text.split('\n')
  const quoted = new Set<number>()
  const quote: string[] = []

  const addLine = (line: number) => {
    if (quoted.has(line)) return
    quoted.add(line)
    quote.push(`> ${source[line - 1] ?? ''}`.trimEnd())
  }

  for (const place of places) {
    const { first, last } = linesOf(text, place)
    const count = last - first + 1

    if (count > MAX_QUOTED_LINES) {
      addLine(first)
      quote.push(`> (${count - 2} more lines)`)
      addLine(last)
    } else {
      for (let line = first; line <= last; line++) addLine(line)
    }
  }

  return quote
}

const capitalize = (sentence: string) => sentence.charAt(0).toUpperCase() + sentence.slice(1)

function listItem(number: number, lines: string[]): string {
  const marker = `${number}. `
  const indent = ' '.repeat(marker.length)

  return marker + lines.map((line, i) => (i > 0 && line ? indent + line : line)).join('\n')
}

/** The comments going out in a round, as markdown an agent can act on. `path` is the document's, as shown. */
export function agentFeedback(input: {
  path: string
  round: number
  text: string
  comments: DocumentComment[]
}): string {
  const { path, round, text } = input

  const items = inDocumentOrder(input.comments).map((comment, i) => {
    const places = capitalize(comment.places.map(place => namePlace(text, place)).join('; '))
    return listItem(i + 1, [places, ...quoteLines(text, comment.places), '', ...comment.body.split('\n')])
  })

  const intro = `Feedback on ${path}, round ${round}.\nRevise the file in place. Answer questions in the file, where they belong.`
  return `${[intro, ...items].join('\n\n')}\n`
}
