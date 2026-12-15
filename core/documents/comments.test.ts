import { describe, expect, it } from 'vitest'
import {
  documentStatus,
  inDocumentOrder,
  isInPlace,
  newComment,
  placeIn,
  removeWarning,
  resolved,
  sentInRound,
  withBody,
  withPlace,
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
    const edited = withBody(comment('c1', { kind: 'sent', round: 1 }), 'Why not?', 'T2')

    expect(edited).toMatchObject({ body: 'Why not?', status: { kind: 'unsent' }, createdAt: 'T1', updatedAt: 'T2' })
  })

  it('is unsent again with another place, which goes where it sits in the document', () => {
    const sent = comment('c1', { kind: 'sent', round: 1 })
    const added = withPlace(sent, place(2, 'limit'), 'T2')

    expect(added).toMatchObject({ status: { kind: 'unsent' }, updatedAt: 'T2' })
    expect(added.places).toEqual([place(2, 'limit'), place(10, 'Redis')])
  })

  it('keeps the round it was sent in when resolved', () => {
    const done = resolved(comment('c1', { kind: 'sent', round: 2 }), 'T2')

    expect(done).toMatchObject({ status: { kind: 'resolved', round: 2 }, updatedAt: 'T2' })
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
