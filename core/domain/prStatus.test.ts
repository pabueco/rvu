import { describe, expect, it } from 'vitest'
import {
  checkSections,
  checksBreakdown,
  checksLabel,
  newestOpenPr,
  prState,
  prStateChanges,
  reviewStatus,
  threadProgress,
  unresolvedThreads,
} from './prStatus'
import type { CheckItem, CheckKind, ConvEvent, PrSignals, PullRequest, PullSnapshot, ThreadRecord } from './types'

describe('prState', () => {
  const pr = (extra: Partial<PullRequest>) =>
    ({ status: 'open', merged: false, isDraft: false, ...extra }) as PullRequest

  it('tells the four states apart', () => {
    expect(prState(pr({}))).toBe('open')
    expect(prState(pr({ isDraft: true }))).toBe('draft')
    expect(prState(pr({ status: 'closed' }))).toBe('closed')
    expect(prState(pr({ status: 'closed', merged: true }))).toBe('merged')
  })

  it("doesn't call a merged PR a draft", () => {
    expect(prState(pr({ status: 'closed', merged: true, isDraft: true }))).toBe('merged')
  })
})

describe('prStateChanges', () => {
  const open = { status: 'open', isDraft: false } as const
  const draft = { status: 'open', isDraft: true } as const
  const closed = { status: 'closed', isDraft: false } as const
  const closedDraft = { status: 'closed', isDraft: true } as const

  it.each([
    [open, 'draft', ['draft']],
    [open, 'closed', ['close']],
    [draft, 'open', ['ready']],
    [draft, 'closed', ['close']],
    [closed, 'open', ['reopen']],
    [closed, 'draft', ['reopen', 'draft']],
    [closedDraft, 'draft', ['reopen']],
    [closedDraft, 'open', ['reopen', 'ready']],
  ] as const)('takes %o to %s with %j', (pr, target, changes) => {
    expect(prStateChanges(pr, target)).toEqual(changes)
  })

  it.each([
    [open, 'open'],
    [draft, 'draft'],
    [closed, 'closed'],
    [closedDraft, 'closed'],
  ] as const)('does nothing for %o already %s', (pr, target) => {
    expect(prStateChanges(pr, target)).toEqual([])
  })
})

describe('checkSections', () => {
  const item = (name: string, kind: CheckKind): CheckItem => ({ id: name, name, url: null, kind })
  const summary = (sections: ReturnType<typeof checkSections>) =>
    sections.map(section => [section.label, section.checks.map(check => check.name)])

  it("puts what needs a look first, and keeps the host's order within a section", () => {
    const items = [
      item('a', 'passed'),
      item('b', 'skipped'),
      item('c', 'running'),
      item('d', 'failed'),
      item('e', 'passed'),
      item('f', 'cancelled'),
      item('g', 'failed'),
    ]
    expect(summary(checkSections({ items }))).toEqual([
      ['Failing', ['d', 'g']],
      ['Cancelled', ['f']],
      ['Running', ['c']],
      ['Passed', ['a', 'e']],
      ['Skipped', ['b']],
    ])
  })

  it('leaves out kinds there are none of', () => {
    expect(summary(checkSections({ items: [item('a', 'passed')] }))).toEqual([['Passed', ['a']]])
  })

  it('has nothing to list for a summary cached before it held the checks', () => {
    expect(checkSections({})).toEqual([])
  })
})

describe('unresolvedThreads', () => {
  it('counts the code threads still open', () => {
    expect(unresolvedThreads({ resolved: 2, total: 5 })).toBe(3)
  })

  it('is 0 without any', () => {
    expect(unresolvedThreads(null)).toBe(0)
  })
})

describe('threadProgress', () => {
  const thread = (kind: ThreadRecord['kind'], isResolved = false) => ({ kind, isResolved }) as ThreadRecord

  it('counts resolved code threads out of all of them', () => {
    expect(
      threadProgress({ threads: [thread('code', true), thread('code'), thread('code', true)], events: [] }),
    ).toEqual({
      resolved: 2,
      total: 3,
    })
  })

  it('leaves out threads that can’t be resolved', () => {
    expect(
      threadProgress({ threads: [thread('main'), thread('review_summary'), thread('code', true)], events: [] }),
    ).toEqual({
      resolved: 1,
      total: 1,
    })
  })

  it('leaves out threads only the viewer sees, until their review is submitted', () => {
    const own = { ...thread('code'), key: 'own' }
    const s = { threads: [own], events: [{ threadKey: 'own', pending: true } as ConvEvent] }
    expect(threadProgress(s)).toBeNull()
    expect(threadProgress({ ...s, events: [{ threadKey: 'own' } as ConvEvent] })).toEqual({ resolved: 0, total: 1 })
  })

  it('has no count without code threads, which is all an unloaded PR looks like', () => {
    expect(threadProgress({ threads: [thread('main')], events: [] })).toBeNull()
    expect(threadProgress({ threads: [], events: [] })).toBeNull()
  })
})

describe('reviewStatus', () => {
  const noDecision: PrSignals = { reviewDecision: null, mergeable: 'unknown', checks: null }
  const pr = (extra: Partial<PullRequest> = {}) =>
    ({ reviewRequests: [], signals: noDecision, ...extra }) as PullRequest
  const review = (login: string, reviewState: string, at: string) =>
    ({ kind: 'review', actor: { login, kind: 'user' }, reviewState, at }) as ConvEvent

  it("prefers the host's decision", () => {
    const signals: PrSignals = { ...noDecision, reviewDecision: 'review_required' }
    expect(reviewStatus({ pr: pr({ signals }), events: [review('a', 'APPROVED', '1')] })).toBe('review_required')
  })

  it('falls back to the reviews when the host has no decision', () => {
    expect(reviewStatus({ pr: pr(), events: [review('a', 'APPROVED', '1')] })).toBe('approved')
  })

  it("lets one person's changes requested outweigh another's approval", () => {
    const events = [review('a', 'APPROVED', '2'), review('b', 'CHANGES_REQUESTED', '1')]
    expect(reviewStatus({ pr: pr(), events })).toBe('changes_requested')
  })

  it("uses each reviewer's latest verdict", () => {
    const events = [review('a', 'APPROVED', '2'), review('a', 'CHANGES_REQUESTED', '1')]
    expect(reviewStatus({ pr: pr(), events })).toBe('approved')
  })

  it("doesn't let a comment overturn a verdict", () => {
    const events = [review('a', 'APPROVED', '1'), review('a', 'COMMENTED', '2')]
    expect(reviewStatus({ pr: pr(), events })).toBe('approved')
  })

  it('drops a dismissed verdict', () => {
    const events = [review('a', 'APPROVED', '1'), review('a', 'DISMISSED', '2')]
    expect(reviewStatus({ pr: pr(), events })).toBeNull()
  })

  it('reports a pending request, and nothing without one', () => {
    expect(reviewStatus({ pr: pr({ reviewRequests: [{ kind: 'user', login: 'a' }] }), events: [] })).toBe(
      'review_requested',
    )
    expect(reviewStatus({ pr: pr(), events: [] })).toBeNull()
    expect(reviewStatus({ pr: pr({ signals: null }), events: [] })).toBeNull()
  })
})

describe('checksLabel', () => {
  const none = { total: 12, passed: 0, failed: 0, cancelled: 0, pending: 0 }

  it("says what's most useful for each state", () => {
    expect(checksLabel({ ...none, state: 'success', passed: 1 })).toBe('1 check passed')
    expect(checksLabel({ ...none, state: 'success', passed: 12 })).toBe('12 checks passed')
    expect(checksLabel({ ...none, state: 'failure', failed: 2, pending: 3 })).toBe('2 failing')
    expect(checksLabel({ ...none, state: 'cancelled', cancelled: 1 })).toBe('1 cancelled')
    expect(checksLabel({ ...none, state: 'pending', pending: 3 })).toBe('3 running')
    expect(checksLabel({ ...none, state: 'waiting', waiting: 2 })).toBe('2 waiting')
  })

  it('says what already went wrong while checks still run', () => {
    expect(checksLabel({ ...none, state: 'pending', pending: 3, failed: 1 })).toBe('3 running, 1 failing')
    expect(checksLabel({ ...none, state: 'pending', pending: 3, cancelled: 1 })).toBe('3 running, 1 cancelled')
  })

  it('has something to say when every check was skipped', () => {
    expect(checksLabel({ ...none, state: 'success', total: 3 })).toBe('Checks passed')
  })
})

describe('checksBreakdown', () => {
  it('lists every kind of result there is, one per line, working out the skipped ones', () => {
    expect(checksBreakdown({ state: 'cancelled', total: 43, passed: 38, failed: 0, cancelled: 1, pending: 0 })).toBe(
      '1 cancelled\n38 passed\n4 skipped',
    )
  })

  it('counts waiting checks, and reads summaries cached without them', () => {
    expect(
      checksBreakdown({ state: 'waiting', total: 4, passed: 2, failed: 0, cancelled: 0, pending: 0, waiting: 1 }),
    ).toBe('1 waiting\n2 passed\n1 skipped')
    expect(checksBreakdown({ state: 'success', total: 3, passed: 2, failed: 0, cancelled: 0, pending: 0 })).toBe(
      '2 passed\n1 skipped',
    )
  })

  it("leaves out what didn't happen", () => {
    expect(checksBreakdown({ state: 'success', total: 2, passed: 2, failed: 0, cancelled: 0, pending: 0 })).toBe(
      '2 passed',
    )
  })
})

describe('newestOpenPr', () => {
  const snapshot = (key: string, status: PullRequest['status'], createdAt: string) =>
    ({ pr: { key, status, createdAt } }) as PullSnapshot

  it('is the open PR created last, whatever its number', () => {
    const snapshots = [
      snapshot('o/r#9', 'open', '2026-01-01T00:00:00Z'),
      snapshot('o/r#2', 'open', '2026-03-01T00:00:00Z'),
      snapshot('o/r#5', 'open', '2026-02-01T00:00:00Z'),
    ]
    expect(newestOpenPr(snapshots)?.key).toBe('o/r#2')
  })

  it('skips closed PRs', () => {
    const snapshots = [
      snapshot('o/r#1', 'open', '2026-01-01T00:00:00Z'),
      snapshot('o/r#2', 'closed', '2026-03-01T00:00:00Z'),
    ]
    expect(newestOpenPr(snapshots)?.key).toBe('o/r#1')
  })

  it('is null without an open PR', () => {
    expect(newestOpenPr([])).toBeNull()
    expect(newestOpenPr([snapshot('o/r#1', 'closed', '2026-01-01T00:00:00Z')])).toBeNull()
  })
})
