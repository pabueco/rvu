import { shortSha } from '../domain/words'
import { placeOfRegion } from './answer'
import { FIT_LABELS, type Mechanical, type Move, type Part } from './parts'
import type { Review } from './review'

const MECHANICAL_LINES: Record<Exclude<Mechanical['kind'], 'rename'>, string> = {
  imports: 'Mechanical: imports.',
  formatting: 'Mechanical: formatting.',
  other: "Mechanical: an edit that doesn't change behavior.",
}

/** A part as text for an agent's prompt, without code: the agent has the checkout to read. */
export function partForAgent(
  part: Part,
  review: Pick<Review, 'head' | 'own' | 'parts'>,
  pr: { number: number },
): string {
  const mapped = review.own ? 'in your checkout' : `at ${shortSha(review.head)}`
  const header = `Part: ${part.title} (PR #${pr.number}, mapped ${mapped})`

  return [header, kindText(part, review.parts), part.summary, placesText(part)]
    .filter(section => section !== '')
    .join('\n\n')
}

/** What kind of part it is: a claim with how well the code fits it, or the group it's in. */
function kindText(part: Part, parts: readonly Part[]): string {
  switch (part.kind) {
    case 'claim': {
      const fit =
        part.fit.kind === 'matches' ? `${FIT_LABELS.matches}.` : `${FIT_LABELS[part.fit.kind]}: ${part.fit.note}`
      return `From the description: "${part.quote}"\n${fit}`
    }
    case 'unmentioned':
      return 'Not in the description.'
    case 'mechanical':
      return part.mechanical.kind === 'rename'
        ? `Mechanical: renames ${part.mechanical.from} to ${part.mechanical.to}.`
        : MECHANICAL_LINES[part.mechanical.kind]
    case 'tests':
      return testsText(part, parts)
  }
}

/** Names the covered parts by title, since the agent asked about this part has no map to look ids up in. */
function testsText(part: Extract<Part, { kind: 'tests' }>, parts: readonly Part[]): string {
  const covered = part.covers.flatMap(id => parts.find(candidate => candidate.id === id)?.title ?? [])

  return covered.length > 0 ? `Tests, for: ${covered.join(', ')}.` : 'Tests.'
}

function moveText({ from, to, note }: Move): string {
  const places = `${placeOfRegion(from)} → ${placeOfRegion(to)}`
  return note ? `${places}: ${note}` : places
}

/** Where its code is: the changed lines, then the moves. */
function placesText({ changes, moves }: Part): string {
  const sections = [
    ...(changes.length > 0 ? ['Changes:', ...changes.map(change => `- ${placeOfRegion(change)}`)] : []),
    ...(moves.length > 0 ? ['Moves:', ...moves.map(move => `- ${moveText(move)}`)] : []),
  ]

  return sections.join('\n')
}
