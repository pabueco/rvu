import { describe, expect, it } from 'vitest'
import type { PullRequest, PullSnapshot, Viewer } from '../domain/types'
import { commandBarPrs, githubFallback, parsePrReference, searchCommandBar, type CommandBarPr } from './commandBar'

const viewer: Viewer = { login: 'me', teams: [] }

function snap(number: number, title: string, extra: Partial<PullRequest> = {}): PullSnapshot {
  return {
    pr: {
      key: `o/r#${number}`,
      nodeId: `n${number}`,
      repo: 'o/r',
      number,
      title,
      url: '',
      author: { login: 'anna', kind: 'user' },
      isDraft: false,
      isCrossRepository: false,
      baseRef: 'main',
      baseOid: 'base',
      headRef: `branch-${number}`,
      headOid: 'x',
      createdAt: '',
      updatedAt: '2026-01-01',
      assignees: [],
      labels: [],
      reviewRequests: [],
      status: 'open',
      merged: false,
      stats: null,
      signals: null,
      ...extra,
    },
    threads: [],
    events: [],
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
  }
}

const mine = { author: { login: 'me', kind: 'user' as const } }
const numbers = (entries: CommandBarPr[]) => entries.map(e => e.pr.number)
const search = (snapshots: PullSnapshot[], query: string) => searchCommandBar(commandBarPrs(snapshots, viewer), query)

describe('commandBarPrs', () => {
  it('orders open before closed, then by role, then newest first', () => {
    const entries = commandBarPrs(
      [
        snap(1, 'closed mine', { ...mine, status: 'closed' }),
        snap(2, 'other'),
        snap(3, 'mine, older', { ...mine, updatedAt: '2026-01-01' }),
        snap(4, 'mine, newer', { ...mine, updatedAt: '2026-02-01' }),
      ],
      viewer,
    )
    expect(numbers(entries)).toEqual([4, 3, 2, 1])
  })
})

describe('searchCommandBar', () => {
  it("shows only the viewer's own PRs with nothing typed", () => {
    const results = search([snap(1, 'a', mine), snap(2, 'b'), snap(3, 'c', { status: 'closed' })], '  ')
    expect(numbers(results.involved)).toEqual([1])
    expect(results.other).toEqual([])
    expect(results.closed).toEqual([])
    expect(results.people).toEqual([])
  })

  it('finds a PR by part of its title, ignoring case', () => {
    expect(numbers(search([snap(1, 'Keep Popover open'), snap(2, 'Other')], 'popover').other)).toEqual([1])
  })

  it('needs every word to match, in any order', () => {
    const snapshots = [snap(1, 'Keep popover open'), snap(2, 'Keep menu open')]
    expect(numbers(search(snapshots, 'open popover').other)).toEqual([1])
  })

  it('finds a PR by branch, author or repo', () => {
    const snapshots = [
      snap(1, 'a', { headRef: 'fix-icons' }),
      snap(2, 'b', { author: { login: 'evan', kind: 'user' } }),
    ]
    expect(numbers(search(snapshots, 'fix-icons').other)).toEqual([1])
    expect(numbers(search(snapshots, 'evan').other)).toEqual([2])
    expect(numbers(search(snapshots, 'o/r').other)).toEqual([1, 2])
  })

  it('combines an author and a title without any syntax', () => {
    const evan = { author: { login: 'evan', kind: 'user' as const } }
    const snapshots = [snap(1, 'popover', evan), snap(2, 'popover'), snap(3, 'menu', evan)]
    expect(numbers(search(snapshots, '@evan popover').other)).toEqual([1])
  })

  it('takes an exact number over the same digits anywhere else', () => {
    const snapshots = [snap(123, 'a'), snap(1234, 'b'), snap(5, 'fixes 123')]
    expect(numbers(search(snapshots, '123').other)).toEqual([123])
    expect(numbers(search(snapshots, '#123').other)).toEqual([123])
  })

  it('without an exact number, lists numbers starting with it before other matches', () => {
    const snapshots = [snap(5, 'fixes 12'), snap(1234, 'b'), snap(1299, 'c')]
    expect(numbers(search(snapshots, '12').other)).toEqual([1234, 1299, 5])
  })

  it("keeps the viewer's PRs, other open and closed PRs apart", () => {
    const results = search(
      [snap(1, 'popover', mine), snap(2, 'popover'), snap(3, 'popover', { status: 'closed', merged: true })],
      'popover',
    )
    expect(numbers(results.involved)).toEqual([1])
    expect(numbers(results.other)).toEqual([2])
    expect(numbers(results.closed)).toEqual([3])
  })

  it('limits each group', () => {
    const many = Array.from({ length: 30 }, (_, i) => snap(i + 1, 'popover'))
    expect(search(many, 'popover').other).toHaveLength(20)
  })

  it('goes straight to the PR a link or reference names', () => {
    const snapshots = [snap(1, 'a'), snap(2, 'b')]
    expect(numbers(search(snapshots, 'https://github.com/o/r/pull/2').other)).toEqual([2])
    expect(numbers(search(snapshots, 'O/R#1').other)).toEqual([1])
    expect(numbers(search(snapshots, 'o/r#3').other)).toEqual([])
  })

  describe('people', () => {
    const evan = { author: { login: 'evan', kind: 'user' as const } }

    it('finds authors by part of their login, with their PRs and open count', () => {
      const [person, ...rest] = search(
        [snap(1, 'a', evan), snap(2, 'b', { ...evan, status: 'closed' }), snap(3, 'c')],
        '@ev',
      ).people
      expect(rest).toEqual([])
      expect(person!.login).toBe('evan')
      expect(person!.openCount).toBe(1)
      expect(numbers(person!.prs)).toEqual([1, 2])
    })

    it('puts whoever has the most open PRs first', () => {
      const anton = { author: { login: 'anton', kind: 'user' as const } }
      const people = search([snap(1, 'a'), snap(2, 'b', anton), snap(3, 'c', anton)], 'an').people
      expect(people.map(p => p.login)).toEqual(['anton', 'anna'])
    })

    it("doesn't look for people in a search of several words", () => {
      expect(search([snap(1, 'anna popover')], 'anna popover').people).toEqual([])
    })
  })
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

describe('githubFallback', () => {
  it('searches PRs in the added repos', () => {
    const { label, url } = githubFallback(' popover ', ['o/r', 'o/s'])
    expect(label).toBe('Search GitHub for “popover”')
    expect(new URL(url).searchParams.get('type')).toBe('pullrequests')
    expect(new URL(url).searchParams.get('q')).toBe('is:pr popover repo:o/r repo:o/s')
  })

  it('goes straight to a PR it was given a reference to', () => {
    expect(githubFallback('x/y#12', ['o/r'])).toEqual({
      label: 'Open x/y#12 on GitHub',
      url: 'https://github.com/x/y/pull/12',
    })
  })
})
