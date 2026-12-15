import { inDocumentOrder, isInPlace, type CommentPlace, type DocumentComment } from './comments'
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
  if (!isInPlace(text, place)) return `${nameWords(place.quote)} (moved or changed since)`

  const { first, last } = linesOf(text, place)
  const lines = first === last ? `line ${first}` : `lines ${first}–${last}`

  return `${lines}, ${nameWords(place.quote)}`
}

/** A line to quote. The same one has the same `id`, also from another place. */
interface QuotedLine {
  id: string
  text: string
}

/** A longer range without the lines between its first and last. */
function shortened(lines: QuotedLine[]): QuotedLine[] {
  if (lines.length <= MAX_QUOTED_LINES) return lines

  const first = lines[0]!
  const last = lines.at(-1)!
  return [first, { id: `${first.id}–${last.id}`, text: `(${lines.length - 2} more lines)` }, last]
}

/**
 * The source lines a place is on, or the paragraph it was in when its words aren't there anymore. That one is quoted
 * whole, as it has no line numbers to find the rest by.
 */
function linesToQuote(text: string, place: CommentPlace): QuotedLine[] {
  if (!isInPlace(text, place)) {
    return place.context.split('\n').map((line, i) => ({ id: `${place.context}/${i}`, text: line }))
  }

  const { first, last } = linesOf(text, place)
  const lines = text.split('\n').slice(first - 1, last)
  return shortened(lines.map((line, i) => ({ id: String(first + i), text: line })))
}

/** What the places are on, each line once. */
function quoteLines(text: string, places: CommentPlace[]): string[] {
  const quote = new Map<string, string>()
  for (const line of places.flatMap(place => linesToQuote(text, place))) quote.set(line.id, line.text)

  return [...quote.values()].map(line => `> ${line}`.trimEnd())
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
