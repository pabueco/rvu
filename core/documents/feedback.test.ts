import { describe, expect, it } from 'vitest'
import { newComment, placeIn, withPlace, type DocumentComment } from './comments'
import { agentFeedback } from './feedback'

const text =
  '# Export limits\n\nEach **token** gets 10 exports a minute, counted in Redis.\n\nThe limit lives in `rateLimit.ts`.\n\n1. Count requests.\n2. Return a `429`.\n3. Add `Retry-After`.\n4. Test the limit and the header.\n'

/** The place from the start of `first` to the end of `last`. */
function placeOf(source: string, first: string, last = first) {
  const start = source.indexOf(first)
  return placeIn(source, { start, end: source.indexOf(last, start) + last.length })!
}

const comment = (id: string, body: string, first: string, last = first, source = text): DocumentComment =>
  newComment({ id, documentId: 'd1', place: placeOf(source, first, last), body, now: 'T1' })

/** The comment once its words were deleted. */
const withoutWords = (from: DocumentComment): DocumentComment => ({
  ...from,
  places: from.places.map(place => ({ ...place, end: place.start })),
})

const feedbackOn = (comments: DocumentComment[], source = text) =>
  agentFeedback({ path: '~/plans/limits.md', round: 2, text: source, comments })

describe('agentFeedback', () => {
  it('lists each comment in document order, with its lines, its words and what was written', () => {
    const redis = comment('a', 'We don’t run Redis. Can the window live in the `rate_limits` table instead?', 'Redis')
    const limit = withPlace(
      comment(
        'b',
        'Make the limit a setting.\n![shot](</Users/you/Library/Application Support/rvu/documents/d1/a.png>)',
        '10 exports a minute',
      ),
      text,
      placeOf(text, 'lives in `rateLimit.ts`'),
      'T2',
    )
    const steps = comment('c', 'Steps 3 and 4 repeat this.', 'Count requests.', 'the header.')

    expect(feedbackOn([redis, limit, steps])).toBe(`Feedback on ~/plans/limits.md, round 2.
Revise the file in place. Answer questions in the file, where they belong.

1. Line 3, “10 exports a minute”; line 5, “lives in \`rateLimit.ts\`”
   > Each **token** gets 10 exports a minute, counted in Redis.
   > The limit lives in \`rateLimit.ts\`.

   Make the limit a setting.
   ![shot](</Users/you/Library/Application Support/rvu/documents/d1/a.png>)

2. Line 3, “Redis”
   > Each **token** gets 10 exports a minute, counted in Redis.

   We don’t run Redis. Can the window live in the \`rate_limits\` table instead?

3. Lines 7–10, from “Count requests.” to “Test the limit and the header.”
   > 1. Count requests.
   > (2 more lines)
   > 4. Test the limit and the header.

   Steps 3 and 4 repeat this.
`)
  })

  it('quotes the paragraph as it was for words that are gone', () => {
    const redis = comment('a', 'Why Redis?', 'Redis')
    const revised = `A new first paragraph.\n\n${text}`

    expect(feedbackOn([withoutWords(redis)], revised)).toContain(`1. “Redis” (moved or changed since)
   > Each **token** gets 10 exports a minute, counted in Redis.

   Why Redis?`)
  })

  it('quotes a paragraph once when two places in it are gone', () => {
    const both = withPlace(comment('a', 'Both?', 'token'), text, placeOf(text, 'Redis'), 'T2')

    expect(feedbackOn([withoutWords(both)], `New.\n\n${text}`).match(/> Each/g)).toHaveLength(1)
  })

  it('quotes all of a long paragraph whose words are gone, as there’s no line to find them by', () => {
    const steps = comment('a', 'Why this?', 'Retry-After')

    expect(feedbackOn([withoutWords(steps)], `New.\n\n${text}`)).toContain(`
   > 1. Count requests.
   > 2. Return a \`429\`.
   > 3. Add \`Retry-After\`.
   > 4. Test the limit and the header.
`)
  })

  it('quotes a line once when two places are on it', () => {
    const both = withPlace(comment('a', 'Both?', 'token'), text, placeOf(text, 'Redis'), 'T2')

    expect(feedbackOn([both])).toContain(
      '1. Line 3, “token”; line 3, “Redis”\n   > Each **token** gets 10 exports a minute, counted in Redis.\n\n   Both?\n',
    )
  })

  it('names more than ten words on one line by their first and last ones', () => {
    const source = 'one two three four five six seven eight nine ten eleven'

    expect(feedbackOn([comment('a', 'Long.', 'one', 'ten', source)], source)).toContain(
      'Line 1, “one two three four five six seven eight nine ten”',
    )
    expect(feedbackOn([comment('a', 'Long.', 'one', 'eleven', source)], source)).toContain(
      'Line 1, from “one two three four” to “six seven eight nine ten eleven”',
    )
  })

  it('leaves no whitespace behind on empty lines', () => {
    const source = 'One.\n\nTwo.'

    expect(feedbackOn([comment('a', 'First.\n\nSecond.', 'One.', 'Two.', source)], source)).toContain(
      'Lines 1–3, from “One.” to “Two.”\n   > One.\n   >\n   > Two.\n\n   First.\n\n   Second.\n',
    )
  })

  it('indents as far as the number reaches, so the tenth comment stays one list item', () => {
    const ten = Array.from({ length: 10 }, (_, i) => comment(`c${i}`, 'Why?', 'Redis'))

    expect(feedbackOn(ten)).toContain('10. Line 3, “Redis”\n    > Each')
  })
})
