import { describe, expect, it } from 'vitest'
import type { PullRequest, PullSnapshot, Viewer } from '../domain/types'
import { buildDashboardItems, groupByTurn, type DashboardItem } from './dashboard'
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
      headRef: head,
      headOid: 'x',
      createdAt: '',
      updatedAt: String(number),
      assignees: [],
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
  return buildDashboardItems(input, buildStackViews(input))
}

describe('buildDashboardItems', () => {
  it('lists the viewer\'s stacks, and their PRs outside a stack on their own', () => {
    const items = itemsOf([
      snap(1, 'a', 'main', mine),
      snap(2, 'b', 'a'),
      snap(3, 'c', 'main', asksMe),
      snap(4, 'd', 'main'),
      snap(5, 'e', 'main', { status: 'closed' }),
    ])
    expect(items.map(i => [i.kind, i.key])).toEqual([['stack', 'o/r#1'], ['pr', 'o/r#3']])
  })

  it('leaves out stacks the viewer has no part in', () => {
    expect(itemsOf([snap(1, 'a', 'main'), snap(2, 'b', 'a')])).toEqual([])
  })

  it('gives a PR on its own its turn', () => {
    const [item] = itemsOf([snap(3, 'c', 'main', asksMe)])
    expect(item?.kind === 'pr' && item.pr.turn).toBe('yours')
  })
})

describe('groupByTurn', () => {
  const stack = (key: string, turn: 'yours' | 'merge' | null, updatedAt = '1'): DashboardItem => ({
    kind: 'stack',
    key,
    stack: { updatedAt, buckets: turn ? [{ turn, label: '', prKeys: [], refs: '', waitingFor: null }] : [] } as unknown as StackView,
  })
  const pr = (key: string, turn: 'yours' | 'draft' | null, updatedAt = '1'): DashboardItem => ({
    kind: 'pr',
    key,
    pr: { turn, pr: { updatedAt } } as unknown as StackPr,
  })

  it('groups stacks and PRs by their turn, most relevant first, newest first within', () => {
    const groups = groupByTurn([stack('a', 'merge'), pr('b', 'yours', '3'), stack('c', 'yours', '2'), pr('d', 'draft')])
    expect(groups.map(g => [g.turn, g.items.map(i => i.key)])).toEqual([['yours', ['b', 'c']], ['merge', ['a']], ['draft', ['d']]])
  })

  it('waits with what isn\'t loaded yet', () => {
    expect(groupByTurn([stack('a', null), pr('b', null)]).map(g => [g.turn, g.items.length])).toEqual([['waiting', 2]])
  })
})
