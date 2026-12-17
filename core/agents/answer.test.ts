import { describe, expect, it } from 'vitest'
import { answerForGitHub, parseAnswer, type GitHubNames } from './answer'
import type { Reference } from './references'

describe('parseAnswer', () => {
  it('accepts an answer with as many references as it has, or none', () => {
    const many = Array.from({ length: 20 }, (_, index) => ({ path: 'a.ts', start: index + 1 }))

    expect(parseAnswer({ text: 'hi [1]', references: [{ path: 'a.ts', start: 1, end: 2 }] })).toEqual({
      text: 'hi [1]',
      references: [{ kind: 'lines', path: 'a.ts', at: 'head', start: 1, end: 2 }],
    })
    expect(parseAnswer({ text: 'hi', references: many }).references).toHaveLength(20)
    expect(parseAnswer({ text: 'hi' })).toEqual({ text: 'hi', references: [] })
  })

  it('turns away an answer without text, or that points at nothing', () => {
    expect(() => parseAnswer({ text: '' })).toThrow('text is missing: write your answer in markdown.')
    expect(() => parseAnswer({ text: 'hi', references: [{}] })).toThrow(
      'references[0] needs a path, a comment or an item.',
    )
  })
})

describe('answerForGitHub', () => {
  const plans: Reference = { kind: 'lines', path: 'server/plans.ts', at: 'head', start: 12, end: 12 }
  const csv: Reference = { kind: 'lines', path: 'lib/csv.ts', at: 'base', start: 5, end: 7 }

  const names: GitHubNames = {
    urlOf: threadKey => (threadKey === 't1' ? 'https://github.com/o/r/pull/1#t1' : null),
    titleOf: itemKey => (itemKey === 'i2' ? 'Drops rows' : null),
  }

  it('lists the places, also without markers in the text', () => {
    expect(answerForGitHub({ text: 'It is fine.', references: [plans, csv] }, names)).toBe(
      'It is fine.\n\n[1] `server/plans.ts:12`\n[2] `lib/csv.ts:5-7` before this PR',
    )
  })

  it('lists a comment by its link and an item by its title', () => {
    const references: Reference[] = [
      { kind: 'comment', threadKey: 't1' },
      plans,
      { kind: 'item', itemKey: 'i2' },
      { kind: 'file', path: 'lib/csv.ts' },
    ]

    expect(answerForGitHub({ text: 'See [1] and [3].', references }, names)).toBe(
      'See [1] and [3].\n\n[1] https://github.com/o/r/pull/1#t1\n[2] `server/plans.ts:12`\n[3] Drops rows\n[4] `lib/csv.ts`',
    )
  })

  it('leaves out what is gone, and keeps the numbers of the rest', () => {
    const references: Reference[] = [{ kind: 'comment', threadKey: 'gone' }, { kind: 'item', itemKey: 'i9' }, plans]

    expect(answerForGitHub({ text: 'See [3].', references }, names)).toBe('See [3].\n\n[3] `server/plans.ts:12`')
  })

  it('is the text as written when there are no places to list', () => {
    expect(answerForGitHub({ text: 'Fine [1], `rows[1]`.', references: [] }, names)).toBe('Fine [1], `rows[1]`.')
  })
})
