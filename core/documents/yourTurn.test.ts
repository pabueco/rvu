import { describe, expect, it } from 'vitest'
import { placeIn, type CommentStatus, type DocumentComment } from './comments'
import type { DocumentEntry } from './documents'
import { commentsToCheck, documentGroups, documentStatus, isYourTurn } from './yourTurn'

const TEXT = 'Counted in a table.'

function entry(id: string, rest: Partial<DocumentEntry> = {}): DocumentEntry {
  return {
    id,
    path: `/${id}.md`,
    title: null,
    addedAt: 'T0',
    openedAt: 'T1',
    seenText: TEXT,
    lastRound: null,
    showResolved: false,
    unread: false,
    added: true,
    ...rest,
  }
}

const afterRound = (round: number, rest: Partial<DocumentEntry> = {}) =>
  entry('d1', { lastRound: { round, copiedAt: 'T1' }, ...rest })

const UNSENT: CommentStatus = { kind: 'unsent' }
const SENT: CommentStatus = { kind: 'sent', round: 1 }
const RESOLVED: CommentStatus = { kind: 'resolved', round: 1 }

const onTable = placeIn(TEXT, { start: 11, end: 18 })!
const PLACES = {
  same: onTable,
  changed: { ...onTable, quote: 'Redis' },
  gone: { ...onTable, end: onTable.start, quote: 'Redis' },
}

const comment = (status: CommentStatus, words: keyof typeof PLACES): DocumentComment => ({
  id: 'c1',
  documentId: 'd1',
  body: 'Why?',
  places: [PLACES[words]],
  status,
  createdAt: 'T1',
  updatedAt: 'T1',
})

describe('commentsToCheck', () => {
  it('counts the open ones whose words changed or went', () => {
    const comments = [
      comment(SENT, 'changed'),
      comment(SENT, 'gone'),
      comment(UNSENT, 'gone'),
      comment(SENT, 'same'),
      comment(RESOLVED, 'changed'),
    ]

    expect(commentsToCheck(entry('d1'), comments)).toBe(3)
    expect(commentsToCheck(entry('d1', { seenText: null }), comments)).toBe(0)
  })
})

describe('isYourTurn', () => {
  it('is once the document changed since the round, until it was looked at', () => {
    expect(isYourTurn(afterRound(1, { unread: true }), [comment(SENT, 'same')])).toBe(true)
    expect(isYourTurn(afterRound(1), [comment(SENT, 'same')])).toBe(false)
  })

  it.each(['changed', 'gone'] as const)('is while the words of a comment are %s, until it’s resolved', words => {
    expect(isYourTurn(afterRound(1), [comment(SENT, words)])).toBe(true)
    expect(isYourTurn(afterRound(1), [comment(RESOLVED, words)])).toBe(false)
  })

  it('never is before the first round', () => {
    expect(isYourTurn(entry('d1'), [comment(UNSENT, 'gone')])).toBe(false)
  })
})

describe('documentStatus', () => {
  const twoUnsent = [comment(UNSENT, 'same'), comment(UNSENT, 'same')]

  it.each([
    [
      'Round 2 · 2 comments to check',
      afterRound(2, { unread: true }),
      [comment(SENT, 'changed'), comment(SENT, 'gone'), ...twoUnsent],
    ],
    ['Round 2 · 1 comment to check', afterRound(2), [comment(SENT, 'changed')]],
    ['1 comment to check', entry('d1'), [comment(UNSENT, 'gone')]],
    ['2 unsent', afterRound(1, { unread: true }), twoUnsent],
    ['Changed since round 1', afterRound(1, { unread: true }), [comment(SENT, 'same')]],
    ['Round 1 sent', afterRound(1), [comment(SENT, 'same')]],
    ['No comments', entry('d1'), []],
  ])('says “%s”', (status, document, comments) => {
    expect(documentStatus(document, comments)).toBe(status)
  })
})

describe('documentGroups', () => {
  const round = { round: 1, copiedAt: 'T1' }
  const documents = [
    entry('old change', { openedAt: 'T1', lastRound: round, unread: true }),
    entry('read', { openedAt: 'T2', lastRound: round }),
    entry('new change', { openedAt: 'T3', lastRound: round, unread: true }),
    entry('no comments', { openedAt: 'T4' }),
  ]

  const idsWith = (heldId: string | null) => {
    const { changed, others } = documentGroups(documents, () => [], heldId)
    return { changed: changed.map(doc => doc.id), others: others.map(doc => doc.id) }
  }

  it('splits by whose turn it is, newest first', () => {
    expect(idsWith(null)).toEqual({ changed: ['new change', 'old change'], others: ['no comments', 'read'] })
  })

  it('keeps the held one where it was', () => {
    expect(idsWith('read')).toEqual({ changed: ['new change', 'read', 'old change'], others: ['no comments'] })
  })

  it('looks at each document’s own comments', () => {
    const { changed } = documentGroups(documents, id => (id === 'read' ? [comment(SENT, 'changed')] : []), null)

    expect(changed.map(doc => doc.id)).toContain('read')
  })
})
