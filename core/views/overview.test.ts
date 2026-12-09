import { describe, expect, it } from 'vitest'
import type { PullRequest, PullSnapshot, Viewer } from '../domain/types'
import {
  buildOverviewItems,
  overviewRoleCounts,
  filterOverview,
  groupByTurn,
  isLongWait,
  overviewRows,
  type OverviewItem,
  type TurnGroup,
} from './overview'
import { stackSteps } from './prSteps'
import { buildStackViews, type StackPr, type StackView } from './stacks'

const viewer: Viewer = { login: 'me', teams: [] }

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

function itemsOf(snapshots: PullSnapshot[]) {
  const input = { repo: 'o/r', snapshots, viewer }
  return buildOverviewItems(input, buildStackViews(input))
}

describe('buildOverviewItems', () => {
  it("lists the viewer's stacks, and their PRs outside a stack on their own", () => {
    const items = itemsOf([
      snap(1, 'a', 'main', mine),
      snap(2, 'b', 'a'),
      snap(3, 'c', 'main', asksMe),
      snap(4, 'd', 'main'),
      snap(5, 'e', 'main', { status: 'closed' }),
    ])
    expect(items.map(i => [i.kind, i.key])).toEqual([
      ['stack', 'o/r#1'],
      ['pr', 'o/r#3'],
    ])
  })

  it('leaves out stacks the viewer has no part in', () => {
    expect(itemsOf([snap(1, 'a', 'main'), snap(2, 'b', 'a')])).toEqual([])
  })

  it('gives a PR on its own its turn', () => {
    const [item] = itemsOf([snap(3, 'c', 'main', asksMe)])
    expect(item?.kind === 'pr' && item.pr.turn).toBe('yours')
  })

  it('gives a PR on its own its approval, with nothing below it', () => {
    const passing = { state: 'success' as const, total: 1, passed: 1, failed: 0, cancelled: 0, pending: 0 }
    const signals = { reviewDecision: 'approved' as const, mergeable: 'mergeable' as const, checks: passing }
    const [item] = itemsOf([snap(3, 'c', 'main', { ...mine, signals })])
    expect(item?.kind === 'pr' && item.pr).toMatchObject({ approval: 'ready', blockedBelow: 0, snagBelow: null })
  })
})

describe('filterOverview', () => {
  // A stack of the viewer's own PR with someone else's on it that asks for their review,
  // and a PR on its own that only asks for it.
  const items = () => itemsOf([snap(1, 'a', 'main', mine), snap(2, 'b', 'a', asksMe), snap(3, 'c', 'main', asksMe)])

  it("keeps what has a PR of the viewer's in that role", () => {
    expect(filterOverview(items(), 'mine').map(i => i.key)).toEqual(['o/r#1'])
    expect(filterOverview(items(), 'reviewing').map(i => i.key)).toEqual(['o/r#1', 'o/r#3'])
    expect(filterOverview(items(), 'all')).toHaveLength(2)
  })

  it('sums a stack up by its PRs in that role', () => {
    const [stack] = filterOverview(items(), 'reviewing')
    expect(stack?.kind === 'stack' && stack.stack.buckets.map(b => b.prKeys)).toEqual([['o/r#2']])
  })

  it("keeps a stack's steps when filtering", () => {
    const passing = { state: 'success' as const, total: 1, passed: 1, failed: 0, cancelled: 0, pending: 0 }
    const ready = { signals: { reviewDecision: 'approved' as const, mergeable: 'mergeable' as const, checks: passing } }
    const all = itemsOf([snap(1, 'a', 'main', mine), snap(2, 'b', 'a', ready)])
    const [stack] = all
    const [filtered] = filterOverview(all, 'mine')

    expect(stack?.kind === 'stack' && stack.stack.steps).toEqual(
      stackSteps(stack?.kind === 'stack' ? stack.stack.members : []),
    )
    expect(filtered?.kind === 'stack' && filtered.stack.steps).toEqual(stack?.kind === 'stack' && stack.stack.steps)
  })

  it('counts what each filter would show', () => {
    expect(overviewRoleCounts(items())).toEqual({ all: 2, mine: 1, reviewing: 2 })
  })
})

describe('groupByTurn', () => {
  const stack = (
    key: string,
    turn: 'yours' | 'merge' | null,
    updatedAt = '1',
    since: string | null = null,
  ): OverviewItem => ({
    kind: 'stack',
    key,
    stack: {
      updatedAt,
      buckets: turn ? [{ turn, label: '', prKeys: [], waitingFor: null, since }] : [],
    } as unknown as StackView,
  })
  const pr = (
    key: string,
    turn: 'yours' | 'draft' | null,
    updatedAt = '1',
    since: string | null = null,
  ): OverviewItem => ({
    kind: 'pr',
    key,
    pr: { turn, pr: { updatedAt }, progress: { since } } as unknown as StackPr,
  })

  it('groups stacks and PRs by their turn, most relevant first, newest first within', () => {
    const groups = groupByTurn(
      [stack('a', 'merge'), pr('b', 'yours', '3'), stack('c', 'yours', '2'), pr('d', 'draft')],
      'activity',
    )
    expect(groups.map(g => [g.turn, g.items.map(i => i.key)])).toEqual([
      ['yours', ['b', 'c']],
      ['merge', ['a']],
      ['draft', ['d']],
    ])
  })

  it("puts what has waited longest first, going by its last change where its status can't say", () => {
    const groups = groupByTurn(
      [pr('a', 'yours', '9', '5'), stack('b', 'yours', '9', '2'), pr('c', 'yours', '3')],
      'waiting',
    )
    expect(groups[0]!.items.map(i => i.key)).toEqual(['b', 'c', 'a'])
  })

  it("waits with what isn't loaded yet", () => {
    expect(groupByTurn([stack('a', null), pr('b', null)], 'activity').map(g => [g.turn, g.items.length])).toEqual([
      ['waiting', 2],
    ])
  })
})

describe('overviewRows', () => {
  const member = (number: number, turn: 'yours' | 'merge' | null) =>
    ({ pr: { key: `o/r#${number}` }, turn }) as unknown as StackPr
  const stack: OverviewItem = {
    kind: 'stack',
    key: 'o/r#1',
    stack: { key: 'o/r#1', members: [member(1, 'merge'), member(2, 'yours')] } as unknown as StackView,
  }
  const lone: OverviewItem = { kind: 'pr', key: 'o/r#3', pr: member(3, 'yours') }
  const groups: TurnGroup[] = [
    { turn: 'yours', items: [stack, lone] },
    { turn: 'draft', items: [{ kind: 'pr', key: 'o/r#4', pr: member(4, null) }] },
  ]
  const rowsOf = (collapsed: string[], open: boolean) =>
    overviewRows(
      groups,
      turn => collapsed.includes(turn),
      () => open,
    ).map(r => [r.key, r.turn])

  it("lists a closed stack's own row, and the PRs outside stacks", () => {
    expect(rowsOf(['draft'], false)).toEqual([
      ['stack:o/r#1', 'yours'],
      ['o/r#3', 'yours'],
    ])
  })

  it("lists an open stack's PRs under it, each with its own turn", () => {
    expect(rowsOf(['draft'], true)).toEqual([
      ['stack:o/r#1', 'yours'],
      ['o/r#1', 'merge'],
      ['o/r#2', 'yours'],
      ['o/r#3', 'yours'],
    ])
  })

  it('leaves out the rows of a collapsed group', () => {
    expect(rowsOf(['yours'], false)).toEqual([['o/r#4', null]])
  })
})

describe('isLongWait', () => {
  const now = new Date('2026-01-10T12:00:00Z').getTime()

  it('starts at two days', () => {
    expect(isLongWait('2026-01-08T12:00:00Z', now)).toBe(true)
    expect(isLongWait('2026-01-08T13:00:00Z', now)).toBe(false)
  })
})
