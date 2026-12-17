import { describe, expect, it } from 'vitest'
import { commentAt, linkTarget, parsePrReference } from './linkTargets'
import type { ConvEvent } from './types'

const GH = 'https://github.com/o/r'
const SHA = '0123456789abcdef0123456789abcdef01234567'

const code = (path: string, start: number, end: number) => ({
  kind: 'code',
  repo: 'o/r',
  sha: SHA,
  path,
  lines: { start, end },
})

const commentWith = (url: string): ConvEvent => ({
  id: url,
  kind: 'comment',
  prKey: 'o/r#7',
  at: '2026-01-01T00:00:00Z',
  actor: null,
  url,
})

describe('parsePrReference', () => {
  it.each([
    ['https://github.com/o/r.js/pull/12', 'GitHub link'],
    ['https://github.com/o/r.js/pull/12/files#diff-1', 'GitHub link to a tab'],
    ['https://app.graphite.com/github/pr/o/r.js/12/Some-title', 'Graphite link'],
    ['https://app.graphite.dev/github/pr/o/r.js/12', 'older Graphite link'],
    ['  o/r.js#12 ', 'owner/name#number'],
  ])('reads %s (%s)', text => {
    expect(parsePrReference(text)).toEqual({ repo: 'o/r.js', number: 12 })
  })

  it.each(['12', '#12', 'popover', 'https://github.com/o/r/issues/12'])('leaves %s alone', text => {
    expect(parsePrReference(text)).toBeNull()
  })
})

describe('linkTarget', () => {
  it.each([
    [`${GH}/pull/7`, { kind: 'pr', repo: 'o/r', number: 7 }],
    [`${GH}/pull/7/files#diff-1`, { kind: 'pr', repo: 'o/r', number: 7 }],
    [`${GH}/pull/7#pullrequestreview-3`, { kind: 'pr', repo: 'o/r', number: 7 }],
    ['https://app.graphite.com/github/pr/o/r/7/Some-title#comment-x', { kind: 'pr', repo: 'o/r', number: 7 }],
    [`${GH}/pull/7#issuecomment-12`, { kind: 'comment', repo: 'o/r', number: 7, anchor: 'issuecomment-12' }],
    [`${GH}/pull/7#discussion_r34`, { kind: 'comment', repo: 'o/r', number: 7, anchor: 'discussion_r34' }],
    [`${GH}/pull/7/files#r34`, { kind: 'comment', repo: 'o/r', number: 7, anchor: 'discussion_r34' }],
    [`${GH}/commit/abc1234`, { kind: 'commit', repo: 'o/r', sha: 'abc1234' }],
    [`${GH}/pull/7/commits/${SHA}`, { kind: 'commit', repo: 'o/r', sha: SHA }],
    [`${GH}/blob/${SHA}/src/a.ts#L10-L20`, code('src/a.ts', 10, 20)],
    [`${GH}/blob/${SHA}/src/a.ts#L10`, code('src/a.ts', 10, 10)],
    [`${GH}/blob/${SHA}/src/a.ts#L10C5-L20C3`, code('src/a.ts', 10, 20)],
    [`${GH}/blob/${SHA}/pages/%5Bid%5D.vue?plain=1#L3`, code('pages/[id].vue', 3, 3)],
  ])('reads %s', (href, target) => {
    expect(linkTarget(href)).toEqual(target)
  })

  it.each([
    `${GH}/blob/main/src/a.ts#L10`,
    `${GH}/blob/${SHA}/src/a.ts`,
    `${GH}/issues/7`,
    GH,
    'https://linear.app/acme/issue/WEB-1',
    'tauri://localhost/o/r/commit/abc1234',
  ])('has nothing for %s', href => {
    expect(linkTarget(href)).toBeNull()
  })
})

describe('commentAt', () => {
  it('finds a comment by the whole anchor', () => {
    const events = [commentWith(`${GH}/pull/7#discussion_r345`), commentWith(`${GH}/pull/7#discussion_r34`)]
    expect(commentAt(events, 'discussion_r34')).toBe(events[1])
    expect(commentAt(events, 'discussion_r3')).toBeNull()
  })
})
