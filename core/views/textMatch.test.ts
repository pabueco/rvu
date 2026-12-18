import { describe, expect, it } from 'vitest'
import { FIND_OPTIONS, matchLines, matchSpans, textMatcher, type MatchOptions } from './textMatch'

const spans = (text: string, term: string, o: Partial<MatchOptions> = {}) =>
  matchSpans(text, textMatcher(term, { ...FIND_OPTIONS, ...o })!).map(s => text.slice(s.start, s.end))

describe('textMatcher', () => {
  it('matches literally', () => expect(spans('a.b( axb(', 'a.b(')).toEqual(['a.b(']))

  it('ignores case unless asked', () => {
    expect(spans('Retry retry', 'retry')).toEqual(['Retry', 'retry'])
    expect(spans('Retry retry', 'retry', { matchCase: true })).toEqual(['retry'])
  })

  it('whole word bounds only word edges', () => {
    expect(spans('retry retryCount scheduleRetry', 'retry', { wholeWord: true })).toEqual(['retry'])
    expect(spans('a?.b', '?.', { wholeWord: true })).toEqual(['?.'])
    expect(spans('x.y xx.y', 'x.', { wholeWord: true })).toEqual(['x.'])
  })

  it('has no matcher for a blank term', () => expect(textMatcher('   ', FIND_OPTIONS)).toBeNull())
})

describe('matchLines', () => {
  it('numbers lines from match offsets', () => {
    expect(matchLines('one\ntwo retry\n\nretry x retry', textMatcher('retry', FIND_OPTIONS)!)).toEqual([
      { line: 2, text: 'two retry', spans: [{ start: 4, end: 9 }] },
      {
        line: 4,
        text: 'retry x retry',
        spans: [
          { start: 0, end: 5 },
          { start: 8, end: 13 },
        ],
      },
    ])
  })
})
