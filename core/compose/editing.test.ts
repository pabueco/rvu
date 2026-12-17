import { describe, expect, it } from 'vitest'
import type { ThreadRecord } from '../domain/types'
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
  const actor = (login: string) => ({ actor: { login, kind: 'user' as const } })
  const view = (thread: Partial<ThreadRecord> = {}) => ({
    pr: { repo: 'o/r', headOid: 'h2' },
    thread: {
      kind: 'code' as const,
      path: 'a.ts',
      isOutdated: false,
      lineRange: { start: 3, end: 4 },
      url: 'https://github.com/o/r/pull/1#t',
      ...thread,
    },
    messages: [actor('ann'), actor('ben'), actor('ann'), { actor: null }],
  })
  const filesAt: Record<string, string> = { 'h2:a.ts': 'one\ntwo\nthree\nfour\n' }
  const readFile = async (commit: string, path: string) => filesAt[`${commit}:${path}`] ?? null

  const suggestionOf = (thread: Partial<ThreadRecord>) => editorContextOf(view(thread), readFile).suggestion

  it("takes a thread's repo, its writers once each and its page", () => {
    expect(editorContextOf(view(), readFile)).toMatchObject({
      kind: 'pr',
      repo: 'o/r',
      participants: ['ann', 'ben'],
      webUrl: 'https://github.com/o/r/pull/1#t',
    })
  })

  it("suggests the lines the thread is at now, as they are at the PR's head", async () => {
    const moved = { originalRange: { start: 1, end: 1 }, diffHunk: '@@ -0,0 +1,4 @@\n+three\n+x\n+y\n+z' }
    expect(await suggestionOf(moved)?.()).toBe('```suggestion\nthree\nfour\n```\n')
  })

  it('suggests a single line', async () => {
    expect(await suggestionOf({ lineRange: { start: null, end: 2 } })?.()).toBe('```suggestion\ntwo\n```\n')
  })

  it('leaves out the carriage returns of a file with Windows line endings', async () => {
    const { suggestion } = editorContextOf(view(), async () => 'one\r\ntwo\r\nthree\r\nfour\r\n')
    expect(await suggestion?.()).toBe('```suggestion\nthree\nfour\n```\n')
  })

  it("offers nothing where GitHub wouldn't apply it", () => {
    const onOldSide = { subject: 'lines', side: 'old', startSide: 'old', start: 3, end: 4 } as const

    expect(suggestionOf({ isOutdated: true })).toBeNull()
    expect(suggestionOf({ kind: 'main', path: null })).toBeNull()
    expect(suggestionOf({ lineRange: null })).toBeNull()
    expect(suggestionOf({ place: { subject: 'file' } })).toBeNull()
    expect(suggestionOf({ place: onOldSide })).toBeNull()
  })

  it("fails when the lines can't be read", async () => {
    await expect(suggestionOf({ path: 'gone.ts' })?.()).rejects.toThrow('Couldn’t read these lines of gone.ts.')
    await expect(suggestionOf({ lineRange: { start: 90, end: 91 } })?.()).rejects.toThrow(
      'Couldn’t read these lines of a.ts.',
    )
  })
})

describe('suggestionBlock', () => {
  it('holds the lines', () => {
    expect(suggestionBlock(['two', '  three'])).toBe('```suggestion\ntwo\n  three\n```\n')
  })

  it('uses a longer fence when the code has backticks', () => {
    expect(suggestionBlock(['const a = ```x```'])).toBe('````suggestion\nconst a = ```x```\n````\n')
  })
})
