import { describe, expect, it } from 'vitest'
import type { CheckSummary, PullRequest, PullSnapshot, Viewer } from '../domain/types'
import { authorNames, buildStackViews, stackPosition, stripLayout, type StackPr } from './stacks'

const viewer: Viewer = { login: 'me', teams: [] }
const failing: CheckSummary = { state: 'failure', total: 1, passed: 0, failed: 1, cancelled: 0, pending: 0 }

function snap(number: number, head: string, base: string, extra: Partial<PullRequest> = {}): PullSnapshot {
  return {
    pr: {
      key: `o/r#${number}`,
      nodeId: `n${number}`,
      repo: 'o/r',
      number,
      title: `feat(app): change ${number}`,
      url: '',
      author: { login: 'anna', kind: 'user' },
      isDraft: false,
      isCrossRepository: false,
      baseRef: base,
      baseOid: 'base',
      headRef: head,
      headOid: 'x',
      createdAt: '',
      updatedAt: String(number),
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
    detailUpdatedAt: 't',
    pushActivity: [],
    pushActivityHead: null,
  }
}

const mine = { author: { login: 'me', kind: 'user' as const } }
const asksMe = { reviewRequests: [{ kind: 'user' as const, login: 'me' }] }
const asksBen = { reviewRequests: [{ kind: 'user' as const, login: 'ben' }] }

const only = (snapshots: PullSnapshot[]) => {
  const stacks = buildStackViews({ repo: 'o/r', snapshots, viewer })
  expect(stacks).toHaveLength(1)
  return stacks[0]!
}

describe('buildStackViews', () => {
  it("lists everyone's PRs together, top first, each from the viewer's side", () => {
    const stack = only([snap(1, 'a', 'main', mine), snap(2, 'b', 'a', asksMe), snap(3, 'c', 'b', asksBen)])
    expect(stack.members.map(m => [m.pr.number, m.role])).toEqual([
      [3, 'other'],
      [2, 'reviewing'],
      [1, 'mine'],
    ])
    expect(stack.baseRef).toBe('main')
    expect(stack.involved).toBe(true)
  })

  it('names who a followed PR waits for', () => {
    const stack = only([snap(1, 'a', 'main', asksBen), snap(2, 'b', 'a')])
    expect(stack.members.at(-1)!.progress?.label).toBe('Waiting for ben')
  })

  it("leads with the viewer's move, and keeps the rest of its turns in order", () => {
    const stack = only([snap(1, 'a', 'main', asksBen), snap(2, 'b', 'a', asksMe), snap(3, 'c', 'b', { isDraft: true })])
    expect(stack.buckets.map(b => b.turn)).toEqual(['yours', 'waiting', 'draft'])
    expect(stack.tone).toBe('action')
    expect(stack.members.map(m => m.turn)).toEqual(['draft', 'yours', 'waiting'])
  })

  it('puts the viewer first among the authors, each once', () => {
    const stack = only([snap(1, 'a', 'main'), snap(2, 'b', 'a', mine), snap(3, 'c', 'b')])
    expect(stack.authors.map(a => a.login)).toEqual(['me', 'anna'])
  })

  it('names the viewer among the authors as You, in any case', () => {
    const stack = only([snap(1, 'a', 'main'), snap(2, 'b', 'a', mine)])
    expect(authorNames(stack, { login: 'ME', teams: [] })).toBe('You, anna')
    expect(authorNames(stack, null)).toBe('me, anna')
  })

  it('adds up what needs doing, and takes the newest activity', () => {
    const conflicting = {
      ...mine,
      signals: { reviewDecision: null, mergeable: 'conflicting' as const, checks: failing },
    }
    const stack = only([
      snap(1, 'a', 'main', conflicting),
      snap(2, 'b', 'a', { signals: { reviewDecision: null, mergeable: 'mergeable', checks: failing } }),
    ])
    expect(stack).toMatchObject({ failing: 2, conflicts: 1, updatedAt: '2' })
  })

  it('adds up the changes of the PRs whose size is known', () => {
    const sized = (additions: number, deletions: number) => ({ stats: { additions, deletions, changedFiles: 1 } })
    expect(only([snap(1, 'a', 'main', sized(10, 2)), snap(2, 'b', 'a', sized(5, 1)), snap(3, 'c', 'b')]).stats).toEqual(
      { additions: 15, deletions: 3, changedFiles: 2 },
    )
    expect(only([snap(1, 'a', 'main'), snap(2, 'b', 'a')]).stats).toBeNull()
  })

  it("isn't the viewer's when they have no part in any of its PRs", () => {
    expect(only([snap(1, 'a', 'main'), snap(2, 'b', 'a')]).involved).toBe(false)
  })
})

describe('stripLayout', () => {
  const stackOf = (count: number, extra: (n: number) => Partial<PullRequest> = () => ({})) =>
    only(Array.from({ length: count }, (_, i) => snap(i + 1, `b${i + 1}`, i ? `b${i}` : 'main', extra(i + 1))))
  const numbersOf = (marks: ReturnType<typeof stripLayout>['main']) =>
    marks.map(m => (m.kind === 'pr' ? m.pr.pr.number : m.prs.map(p => p.pr.number)))

  it('draws the main line from trunk up', () => {
    expect(numbersOf(stripLayout(stackOf(2).members).main)).toEqual([1, 2])
  })

  it('collapses three or more PRs in a row with the same status', () => {
    const stack = stackOf(5, n => (n === 5 ? { isDraft: true } : asksBen))
    expect(numbersOf(stripLayout(stack.members).main)).toEqual([[1, 2, 3, 4], 5])
  })

  it('keeps the PR on screen apart from a run', () => {
    const stack = stackOf(5, () => asksBen)
    expect(numbersOf(stripLayout(stack.members, 'o/r#2').main)).toEqual([1, 2, [3, 4, 5]])
  })

  it('keeps approved PRs apart from others of the same tone, as their glyph differs', () => {
    const asAction = (m: StackPr, approved: boolean): StackPr => ({
      ...m,
      progress: { tone: 'action', label: '', people: [], waitingOn: [], since: null, ...(approved && { approved }) },
    })
    const members = stackOf(4).members.map(m => asAction(m, m.pr.number === 1))
    expect(numbersOf(stripLayout(members).main)).toEqual([1, [2, 3, 4]])
  })

  it('leaves two in a row, and PRs still loading, apart', () => {
    expect(numbersOf(stripLayout(stackOf(2, () => asksBen).members).main)).toEqual([1, 2])
    const loading = stackOf(3).members.map((m): StackPr => ({ ...m, loaded: false, progress: null }))
    expect(numbersOf(stripLayout(loading).main)).toEqual([1, 2, 3])
  })

  it('draws a side branch from the main-line PR it starts at', () => {
    const stack = only([
      snap(1, 'a', 'main'),
      snap(2, 'b', 'a', { isDraft: true }),
      snap(3, 'c', 'b'),
      snap(4, 'side', 'a'),
    ])
    const layout = stripLayout(stack.members)
    expect(numbersOf(layout.main)).toEqual([1, 2, 3])
    expect(layout.branches.map(b => [b.parentKey, numbersOf(b.marks)])).toEqual([['o/r#1', [4]]])
  })
})

describe('stackPosition', () => {
  const chain = [snap(1, 'b1', 'main'), snap(2, 'b2', 'b1'), snap(3, 'b3', 'b2')]
  const forked = [snap(1, 'b1', 'main'), snap(2, 'b2', 'b1'), snap(3, 'b3', 'b1')]

  it('counts places from the bottom, and steps up towards the top', () => {
    const stack = only(chain)
    expect(stackPosition(stack, 'o/r#1')).toMatchObject({ place: 1, count: 3, down: null })
    expect(stackPosition(stack, 'o/r#1')?.up?.pr.number).toBe(2)
    expect(stackPosition(stack, 'o/r#3')).toMatchObject({ place: 3, up: null })
    expect(stackPosition(stack, 'o/r#3')?.down?.pr.number).toBe(2)
  })

  it('gives PRs on side branches places of their own', () => {
    const stack = only(forked)
    const places = stack.members.map(m => stackPosition(stack, m.pr.key)?.place)
    expect([...places].sort()).toEqual([1, 2, 3])
  })

  it('is null for a PR outside the stack', () => {
    expect(stackPosition(only(chain), 'o/r#9')).toBeNull()
  })
})
