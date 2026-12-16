import { describe, expect, it } from 'vitest'
import {
  carriedComment,
  documentStatus,
  inDocumentOrder,
  isGone,
  isInPlace,
  newComment,
  placeIn,
  removeWarning,
  resolved,
  revisionOf,
  sentInRound,
  withBody,
  withPlace,
  wordsState,
  type CommentPlace,
  type CommentStatus,
  type DocumentComment,
} from './comments'

const place = (start: number, quote: string): CommentPlace => ({
  start,
  end: start + quote.length,
  quote,
  context: quote,
})

const comment = (id: string, status: CommentStatus, places = [place(10, 'Redis')]): DocumentComment => ({
  id,
  documentId: 'd1',
  body: 'Why?',
  places,
  status,
  createdAt: 'T1',
  updatedAt: 'T1',
})

describe('placeIn', () => {
  it('leaves the whitespace at both ends out', () => {
    expect(placeIn('say  Redis \n', { start: 3, end: 11 })).toEqual({
      start: 5,
      end: 10,
      quote: 'Redis',
      context: 'say  Redis',
    })
  })

  it('is null when only whitespace was picked', () => {
    expect(placeIn('a   b', { start: 1, end: 4 })).toBeNull()
  })
})

describe('changing a comment', () => {
  it('starts unsent, on its place', () => {
    const added = newComment({ id: 'c1', documentId: 'd1', place: place(3, 'Redis'), body: 'Why?', now: 'T1' })

    expect(added).toEqual(comment('c1', { kind: 'unsent' }, [place(3, 'Redis')]))
  })

  it('is unsent again once edited', () => {
    const edited = withBody(comment('c1', { kind: 'sent', round: 1 }), 'Now with Redis', 'Why not?', 'T2')

    expect(edited).toMatchObject({ body: 'Why not?', status: { kind: 'unsent' }, createdAt: 'T1', updatedAt: 'T2' })
  })

  it('is unsent again with another place, which goes where it sits in the document', () => {
    const sent = comment('c1', { kind: 'sent', round: 1 })
    const added = withPlace(sent, 'A limit + Redis', place(2, 'limit'), 'T2')

    expect(added).toMatchObject({ status: { kind: 'unsent' }, updatedAt: 'T2' })
    expect(added.places).toMatchObject([
      { start: 2, quote: 'limit' },
      { start: 10, quote: 'Redis' },
    ])
  })

  it('keeps the round it was sent in when resolved', () => {
    const done = resolved(comment('c1', { kind: 'sent', round: 2 }), 'T2')

    expect(done).toMatchObject({ status: { kind: 'resolved', round: 2 }, updatedAt: 'T2' })
  })
})

describe('carrying comments to a new text', () => {
  const BEFORE = 'Counted in Redis.\n\nOnce a day.\n'
  const SENT: CommentStatus = { kind: 'sent', round: 1 }
  const UNSENT: CommentStatus = { kind: 'unsent' }

  function on(status: CommentStatus, ...words: string[]) {
    const places = words.map(quote => {
      const start = BEFORE.indexOf(quote)
      return placeIn(BEFORE, { start, end: start + quote.length })!
    })
    return comment('c1', status, places)
  }

  const carry = (before: DocumentComment, text: string) => carriedComment(before, revisionOf(BEFORE, text))
  const wordsNow = (text: string, { places }: DocumentComment) => places.map(({ start, end }) => text.slice(start, end))

  it('moves the place along with its words', () => {
    const text = `Intro.\n\n${BEFORE}`
    const carried = carry(on(SENT, 'Redis'), text)

    expect(wordsNow(text, carried)).toEqual(['Redis'])
    expect(carried).toMatchObject({ places: [{ quote: 'Redis' }], updatedAt: 'T1' })
    expect(wordsState(text, carried)).toBe('same')
  })

  it('keeps what the agent was told once the words changed', () => {
    const text = 'Counted in a table.\n\nOnce a day.\n'
    const carried = carry(on(SENT, 'Redis'), text)

    expect(wordsNow(text, carried)).toEqual(['a table'])
    expect(carried.places).toMatchObject([{ quote: 'Redis', context: 'Counted in Redis.' }])
    expect(wordsState(text, carried)).toBe('changed')
  })

  it('follows the words while the agent hasn’t had the comment', () => {
    const text = 'Counted in a table.\n\nOnce a day.\n'
    const carried = carry(on(UNSENT, 'Redis'), text)

    expect(carried.places).toMatchObject([{ quote: 'a table', context: 'Counted in a table.' }])
    expect(wordsState(text, carried)).toBe('same')
  })

  it.each([SENT, UNSENT])('keeps the words of a $kind comment once they are deleted, for good', status => {
    const text = 'Once a day.\n'
    const later = 'Intro.\n\nOnce a day.\n'
    const gone = carry(on(status, 'Redis'), text)
    const stillGone = carriedComment(gone, revisionOf(text, later))

    for (const [shown, carried] of [
      [text, gone],
      [later, stillGone],
    ] as const) {
      expect(isGone(carried.places[0]!)).toBe(true)
      expect(carried.places[0]!.quote).toBe('Redis')
      expect(wordsState(shown, carried)).toBe('gone')
    }
  })

  it('is the same when the words are only wrapped elsewhere', () => {
    const text = 'Counted\nin Redis.\n\nOnce a\nday.\n'

    expect(wordsState(text, carry(on(SENT, 'Counted in Redis.'), text))).toBe('same')
  })

  it('has changed with one of two places gone, and is gone with both', () => {
    const half = 'Once a day.\n'
    const emptied = '\n'

    expect(wordsState(half, carry(on(SENT, 'Redis', 'day'), half))).toBe('changed')
    expect(wordsState(half, carry(on(UNSENT, 'Redis', 'day'), half))).toBe('same')
    for (const status of [SENT, UNSENT]) {
      expect(wordsState(emptied, carry(on(status, 'Redis', 'day'), emptied))).toBe('gone')
    }
  })

  it('doesn’t land on other words when the quote wasn’t where the place said', () => {
    const misplaced = comment('c1', UNSENT, [place(0, 'Redis')])
    const carried = carry(misplaced, `Intro.\n\n${BEFORE}`)

    expect(isGone(carried.places[0]!)).toBe(true)
    expect(carried.places[0]!.quote).toBe('Redis')
  })

  it('takes the words as they are now when the comment changes', () => {
    const text = 'Counted in a table.\n\nOnce a day.\n'
    const carried = carry(on(SENT, 'Redis'), text)
    const counted = placeIn(text, { start: 0, end: 7 })!

    const edited = withBody(carried, text, 'Why?', 'T2')
    expect(edited).toMatchObject({ status: UNSENT, places: [{ quote: 'a table', context: 'Counted in a table.' }] })
    expect(wordsState(text, edited)).toBe('same')

    const added = withPlace(carried, text, counted, 'T2')
    expect(added).toMatchObject({ status: UNSENT, places: [{ quote: 'Counted' }, { quote: 'a table' }] })
  })

  it('leaves a place that’s gone as it is when the comment changes', () => {
    const text = 'Once a day.\n'
    const gone = carry(on(SENT, 'Redis'), text)
    const day = placeIn(text, { start: 0, end: 4 })!

    expect(withBody(gone, text, 'Why?', 'T2').places).toEqual(gone.places)
    expect(withPlace(gone, text, day, 'T2').places).toEqual([...gone.places, day])
  })
})

describe('sentInRound', () => {
  it('sends only the unsent ones', () => {
    const comments = [
      comment('a', { kind: 'unsent' }),
      comment('b', { kind: 'sent', round: 1 }),
      comment('c', { kind: 'resolved', round: 1 }),
    ]

    expect(sentInRound(comments, 2, 'T2')).toEqual([{ ...comment('a', { kind: 'sent', round: 2 }), updatedAt: 'T2' }])
  })
})

describe('isInPlace', () => {
  it('tells whether the words are still where they were picked', () => {
    const redis = place(11, 'Redis')

    expect(isInPlace('counted in Redis', redis)).toBe(true)
    expect(isInPlace('now counted in Redis', redis)).toBe(false)
  })
})

describe('inDocumentOrder', () => {
  it('sorts by the first place', () => {
    const late = comment('late', { kind: 'unsent' }, [place(20, 'b')])
    const early = comment('early', { kind: 'unsent' }, [place(4, 'a'), place(40, 'c')])

    expect(inDocumentOrder([late, early]).map(c => c.id)).toEqual(['early', 'late'])
  })
})

describe('documentStatus', () => {
  it('says what’s unsent first, then the last round', () => {
    const unsent = [comment('a', { kind: 'unsent' }), comment('b', { kind: 'unsent' })]
    const sent = [comment('c', { kind: 'sent', round: 1 })]

    expect(documentStatus(null, [])).toBe('No comments')
    expect(documentStatus(null, unsent)).toBe('2 unsent')
    expect(documentStatus({ round: 1 }, sent)).toBe('Round 1 sent')
    expect(documentStatus({ round: 1 }, [...sent, ...unsent])).toBe('2 unsent')
  })
})

describe('removeWarning', () => {
  it('names what is lost with the document, if anything', () => {
    expect(removeWarning(0, false)).toBeNull()
    expect(removeWarning(1, false)).toBe('Its unsent comment is deleted with it.')
    expect(removeWarning(2, false)).toBe('Its 2 unsent comments are deleted with it.')
    expect(removeWarning(0, true)).toBe('The comment you’re writing is deleted with it.')
    expect(removeWarning(1, true)).toBe('Its unsent comment and the one you’re writing are deleted with it.')
    expect(removeWarning(2, true)).toBe('Its 2 unsent comments and the one you’re writing are deleted with it.')
  })
})
