import { describe, expect, it } from 'vitest'
import {
  editorContextOf,
  parseLogins,
  quoteBlock,
  rankMentions,
  suggestionBlock,
  type MentionableUser,
} from './editing'

const users: MentionableUser[] = [
  { login: 'anna', name: 'Anna Smith' },
  { login: 'annabel', name: null },
  { login: 'ben', name: 'Ben Annapolis' },
  { login: 'carl', name: 'Carl Joanna' },
  { login: 'dana', name: 'Dana Jones' },
]

const logins = (list: MentionableUser[]) => list.map(u => u.login)

describe('parseLogins', () => {
  it('takes one per line', () => {
    expect(parseLogins('anna\nben\n')).toEqual(['anna', 'ben'])
  })

  it('accepts commas, spaces and an @', () => {
    expect(parseLogins('@anna, ben  carl')).toEqual(['anna', 'ben', 'carl'])
  })

  it('drops duplicates and blanks', () => {
    expect(parseLogins('anna\n\n@anna\n  ')).toEqual(['anna'])
    expect(parseLogins('')).toEqual([])
  })

  it("drops a bot's suffix", () => {
    expect(parseLogins('cursor[bot]\n@ci[bot]')).toEqual(['cursor', 'ci'])
  })
})

describe('rankMentions', () => {
  it('matches login prefixes before names, and names before substrings', () => {
    expect(logins(rankMentions('ann', users))).toEqual(
      ['anna', 'annabel', 'ben', 'carl', 'dana'].filter(l => l !== 'dana'),
    )
  })

  it('puts people in the thread first', () => {
    expect(logins(rankMentions('ann', users, ['annabel']))[0]).toBe('annabel')
  })

  it('matches first and last names', () => {
    expect(logins(rankMentions('jones', users))).toEqual(['dana'])
  })

  it('ignores case', () => {
    expect(logins(rankMentions('ANNA', users))[0]).toBe('anna')
  })

  it('shows everyone for an empty query, participants first', () => {
    expect(logins(rankMentions('', users, ['dana']))[0]).toBe('dana')
    expect(rankMentions('', users)).toHaveLength(5)
  })

  it('respects the limit', () => {
    expect(rankMentions('', users, [], 2)).toHaveLength(2)
  })

  it('returns nothing without a match', () => {
    expect(rankMentions('zzz', users)).toEqual([])
  })
})

describe('quoteBlock', () => {
  it('quotes a line and leaves room for the reply', () => {
    expect(quoteBlock('hello')).toBe('> hello\n\n')
  })

  it('keeps every line in the quote, including blank ones', () => {
    expect(quoteBlock('one\n\ntwo')).toBe('> one\n>\n> two\n\n')
  })

  it('handles the line endings GitHub stores and stray space around the text', () => {
    expect(quoteBlock('\n one\r\ntwo\n')).toBe('> one\n> two\n\n')
  })
})

describe('editorContextOf', () => {
  it("takes a thread's repo, its writers once each, its lines and its page", () => {
    const thread = {
      kind: 'code' as const,
      isOutdated: false,
      lineRange: { start: null, end: 1 },
      diffHunk: '@@ -1 +1 @@\n+x',
      url: 'https://github.com/o/r/pull/1#t',
    }
    const actor = (login: string) => ({ actor: { login, kind: 'user' as const } })
    expect(
      editorContextOf({
        pr: { repo: 'o/r' },
        thread,
        messages: [actor('ann'), actor('ben'), actor('ann'), { actor: null }],
      }),
    ).toEqual({
      kind: 'pr',
      repo: 'o/r',
      participants: ['ann', 'ben'],
      suggestion: '```suggestion\nx\n```\n',
      webUrl: 'https://github.com/o/r/pull/1#t',
    })
  })
})

describe('suggestionBlock', () => {
  const thread = {
    kind: 'code' as const,
    isOutdated: false,
    lineRange: { start: 2, end: 3 },
    diffHunk: '@@ -1,3 +1,3 @@\n one\n-old\n+two\n+three',
  }

  it('takes the commented lines from the new side', () => {
    expect(suggestionBlock(thread)).toBe('```suggestion\ntwo\nthree\n```\n')
  })

  it('handles a single line', () => {
    expect(suggestionBlock({ ...thread, lineRange: { start: null, end: 1 } })).toBe('```suggestion\none\n```\n')
  })

  it('uses a longer fence when the code has backticks', () => {
    const diffHunk = '@@ -1 +1 @@\n+const a = ```x```'
    expect(suggestionBlock({ ...thread, diffHunk, lineRange: { start: null, end: 1 } })).toBe(
      '````suggestion\nconst a = ```x```\n````\n',
    )
  })

  it("offers nothing where GitHub wouldn't apply it", () => {
    expect(suggestionBlock({ ...thread, isOutdated: true })).toBeNull()
    expect(suggestionBlock({ ...thread, kind: 'main' })).toBeNull()
    expect(suggestionBlock({ ...thread, diffHunk: null })).toBeNull()
    expect(suggestionBlock({ ...thread, lineRange: null })).toBeNull()
    expect(suggestionBlock({ ...thread, lineRange: { start: 90, end: 91 } })).toBeNull()
  })
})
