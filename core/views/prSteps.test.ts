import { describe, expect, it } from 'vitest'
import type { ApprovalStage } from '../domain/approval'
import type { ProgressTone } from '../domain/prProgress'
import type { Reviewer, ReviewerState } from '../domain/reviewers'
import type { CheckSummary, PullRequest } from '../domain/types'
import { pr } from '../testing/builders'
import { prSteps, rowStatus, stackSteps, threadsLabel, trackLeft, type SnagBelow, type StepPr } from './prSteps'

const passingChecks: CheckSummary = { state: 'success', total: 2, passed: 2, failed: 0, cancelled: 0, pending: 0 }
const failingChecks: CheckSummary = { state: 'failure', total: 2, passed: 1, failed: 1, cancelled: 0, pending: 0 }
const runningChecks: CheckSummary = { state: 'pending', total: 2, passed: 1, failed: 0, cancelled: 0, pending: 1 }
const clean = { reviewDecision: null, mergeable: 'mergeable' as const, checks: null }

function person(name: string, state: ReviewerState): Reviewer {
  return { name, kind: 'user', state, at: null }
}

function stepPr({
  signals = null,
  people,
  tone,
  approval = null,
  draft = false,
  snagBelow = null,
}: {
  signals?: PullRequest['signals']
  people?: Reviewer[]
  tone?: ProgressTone
  approval?: ApprovalStage | null
  draft?: boolean
  snagBelow?: SnagBelow | null
}): StepPr {
  const progress = people || tone ? progressOf(tone ?? 'waiting', people) : null
  return { pr: pr(1, { signals, isDraft: draft }), progress, approval, snagBelow }
}

function progressOf(tone: ProgressTone, people: Reviewer[] = []) {
  return { tone, label: 'x', people, waitingOn: [], since: null }
}

describe('prSteps', () => {
  it('splits the review bar by verdict, changes first', () => {
    const { review } = prSteps(
      stepPr({
        people: [
          person('a', 'changes_requested'),
          person('b', 'commented'),
          person('c', 'approved'),
          person('d', 'requested'),
        ],
      }),
    )
    expect(review.parts).toEqual([
      { tone: 'changes', share: 0.25 },
      { tone: 'feedback', share: 0.25 },
      { tone: 'approved', share: 0.25 },
    ])
    expect(review.tooltip).toBe('@a: Changes requested\n@b: Commented\n@c: Approved\n@d: Requested')
  })

  const checksOf = (checks: CheckSummary) =>
    prSteps(stepPr({ signals: { reviewDecision: null, mergeable: 'mergeable', checks } })).checks

  it('splits the checks bar by result, what went wrong first and what is still to come last', () => {
    const checks: CheckSummary = {
      state: 'pending',
      total: 20,
      passed: 8,
      failed: 2,
      cancelled: 2,
      pending: 3,
      waiting: 1,
    }
    expect(checksOf(checks)).toEqual({
      parts: [
        { tone: 'failing', share: 0.125 },
        { tone: 'cancelled', share: 0.125 },
        { tone: 'passed', share: 0.5 },
        { tone: 'running', share: 0.1875 },
        { tone: 'waiting', share: 0.0625 },
      ],
      tooltip: '2 failing\n2 cancelled\n3 running\n1 waiting\n8 passed\n4 skipped',
      lines: [
        { kind: 'failed', tone: 'failing', text: '2 failing' },
        { kind: 'cancelled', tone: 'cancelled', text: '2 cancelled' },
        { kind: 'running', tone: 'running', text: '3 running' },
        { kind: 'waiting', tone: 'waiting', text: '1 waiting' },
        { kind: 'passed', tone: 'passed', text: '8 passed' },
        { kind: 'skipped', tone: null, text: '4 skipped' },
      ],
    })
  })

  it('fills the checks bar when they all pass, or every one was skipped', () => {
    expect(checksOf(passingChecks).parts).toEqual([{ tone: 'passed', share: 1 }])
    const skipped: CheckSummary = { state: 'success', total: 3, passed: 0, failed: 0, cancelled: 0, pending: 0 }
    expect(checksOf(skipped)).toMatchObject({ parts: [{ tone: 'passed', share: 1 }], tooltip: '3 skipped' })
  })

  it("says conflicts on anyone's PR, before anything else", () => {
    const { merge } = prSteps(
      stepPr({ signals: { reviewDecision: 'approved', mergeable: 'conflicting', checks: null } }),
    )
    expect(merge).toEqual({ parts: [{ tone: 'conflicts', share: 1 }], tooltip: 'Conflicts with main' })
  })

  it('fills the merge bar when nothing is in the way', () => {
    expect(prSteps(stepPr({ signals: clean })).merge).toEqual({
      parts: [{ tone: 'ready', share: 1 }],
      tooltip: 'Nothing in the way of merging',
    })
  })

  it('ignores review and checks', () => {
    const merge = prSteps(
      stepPr({ signals: { ...clean, checks: failingChecks }, people: [person('a', 'changes_requested')] }),
    ).merge
    expect(merge.parts).toEqual([{ tone: 'ready', share: 1 }])
  })

  it('outlines the merge bar while a PR below has a snag', () => {
    const { merge } = prSteps(stepPr({ signals: clean, snagBelow: { number: 41, snag: 'draft', count: 1 } }))
    expect(merge).toEqual({
      parts: [{ tone: 'ready', share: 1, outlined: true }],
      tooltip: 'Waits for #41 below, which is a draft',
    })
    expect(
      prSteps(stepPr({ signals: clean, snagBelow: { number: 41, snag: 'conflicts', count: 3 } })).merge.tooltip,
    ).toBe('Waits for #41 below, which has conflicts, and 2 more')
  })

  it("says a draft can't merge", () => {
    expect(prSteps(stepPr({ signals: clean, draft: true })).merge).toEqual({
      parts: [],
      tooltip: 'Draft, so it can’t merge yet',
    })
  })

  it('waits for GitHub before saying anything', () => {
    expect(prSteps(stepPr({})).merge).toEqual({ parts: [], tooltip: 'Not checked for conflicts yet' })
    expect(prSteps(stepPr({ signals: { ...clean, mergeable: 'unknown' } })).merge.tooltip).toBe(
      'Not checked for conflicts yet',
    )
  })

  it('has empty steps before anything is known', () => {
    expect(prSteps(stepPr({}))).toEqual({
      review: { parts: [], tooltip: 'No reviewers yet' },
      checks: { parts: [], tooltip: 'No checks', lines: [] },
      merge: { parts: [], tooltip: 'Not checked for conflicts yet' },
    })
  })
})

describe('stackSteps', () => {
  // Changes requested, failing and conflicting; approved, passing and clean; the same, but conflicts below; nothing known.
  const members = [
    stepPr({
      people: [person('a', 'changes_requested')],
      signals: { reviewDecision: null, mergeable: 'conflicting', checks: failingChecks },
    }),
    stepPr({
      people: [person('b', 'approved')],
      approval: 'ready',
      signals: { reviewDecision: 'approved', mergeable: 'mergeable', checks: passingChecks },
    }),
    stepPr({
      people: [person('b', 'approved')],
      approval: 'ready',
      snagBelow: { number: 1, snag: 'conflicts', count: 1 },
      signals: { reviewDecision: 'approved', mergeable: 'mergeable', checks: passingChecks },
    }),
    stepPr({}),
  ]

  it('fills each bar by share of its PRs', () => {
    expect(stackSteps(members)).toEqual({
      review: {
        parts: [
          { tone: 'changes', share: 0.25 },
          { tone: 'approved', share: 0.5 },
        ],
        tooltip: '2 of 4 PRs approved, changes requested on 1',
      },
      checks: {
        parts: [
          { tone: 'failing', share: 0.25 },
          { tone: 'passed', share: 0.5 },
        ],
        tooltip: '1 PR failing\n2 passing\n1 without checks',
        lines: [
          { kind: 'failed', tone: 'failing', text: '1 PR failing' },
          { kind: 'passed', tone: 'passed', text: '2 passing' },
          { kind: null, tone: null, text: '1 without checks' },
        ],
      },
      merge: {
        parts: [
          { tone: 'conflicts', share: 0.25 },
          { tone: 'ready', share: 0.25, outlined: true },
          { tone: 'ready', share: 0.25 },
        ],
        tooltip: '1 PR has conflicts · 1 waits for PRs below · 1 clear',
      },
    })
  })

  it('adds up only what is known', () => {
    expect(stackSteps([stepPr({}), stepPr({})]).merge.tooltip).toBe('No PR is clear to merge yet')
    expect(stackSteps([stepPr({}), stepPr({})]).review.tooltip).toBe('0 of 2 PRs approved')
  })

  it('says when every PR is clear', () => {
    const clear = stepPr({ signals: clean })
    expect(stackSteps([clear, clear]).merge.tooltip).toBe('Nothing in the way on any PR')
  })

  it('says when every PR passes', () => {
    const passes = stepPr({ signals: { reviewDecision: null, mergeable: 'mergeable', checks: passingChecks } })
    const runs = stepPr({ signals: { reviewDecision: null, mergeable: 'mergeable', checks: runningChecks } })
    expect(stackSteps([passes, passes]).checks.tooltip).toBe('Checks pass on every PR')
    expect(stackSteps([passes, runs]).checks).toMatchObject({
      parts: [
        { tone: 'passed', share: 0.5 },
        { tone: 'running', share: 0.5 },
      ],
      tooltip: '1 PR passing\n1 running',
    })
  })

  it('tells cancelled checks apart from failing ones', () => {
    const cancelledChecks: CheckSummary = {
      state: 'cancelled',
      total: 2,
      passed: 1,
      failed: 0,
      cancelled: 1,
      pending: 0,
    }
    const stopped = stepPr({ signals: { reviewDecision: null, mergeable: 'mergeable', checks: cancelledChecks } })
    const fails = stepPr({ signals: { reviewDecision: null, mergeable: 'mergeable', checks: failingChecks } })
    expect(stackSteps([fails, stopped]).checks).toMatchObject({
      parts: [
        { tone: 'failing', share: 0.5 },
        { tone: 'cancelled', share: 0.5 },
      ],
      tooltip: '1 PR failing\n1 cancelled',
    })
  })

  it('says when no PR has checks', () => {
    expect(stackSteps([stepPr({}), stepPr({})]).checks).toEqual({ parts: [], tooltip: 'No checks', lines: [] })
  })

  it('says how many PRs have conflicts', () => {
    const conflicting = stepPr({ signals: { reviewDecision: null, mergeable: 'conflicting', checks: null } })
    expect(stackSteps([conflicting, conflicting]).merge.tooltip).toBe('2 PRs have conflicts')
  })
})

describe('trackLeft', () => {
  it('is what the parts leave of the bar', () => {
    expect(trackLeft([{ tone: 'approved', share: 0.25 }])).toBe(0.75)
    expect(trackLeft([])).toBe(1)
  })

  it('is nothing when the parts fill the bar, rounding aside', () => {
    const sixth = 1 / 6
    const parts = [
      { tone: 'changes' as const, share: sixth },
      { tone: 'feedback' as const, share: 4 * sixth },
      { tone: 'approved' as const, share: sixth },
    ]
    expect(trackLeft(parts)).toBe(0)
  })
})

describe('rowStatus', () => {
  it("says the viewer's ready PR waits for the PRs below", () => {
    expect(rowStatus({ progress: progressOf('ready'), blockedBelow: 2 })).toEqual({
      label: 'Ready once the 2 below are',
      tone: 'done',
    })
    expect(rowStatus({ progress: progressOf('ready'), blockedBelow: 1 })).toEqual({
      label: 'Ready once the PR below is',
      tone: 'done',
    })
  })

  it('is the progress otherwise', () => {
    expect(rowStatus({ progress: progressOf('ready'), blockedBelow: 0 })).toEqual({ label: 'x', tone: 'ready' })
    expect(rowStatus({ progress: null, blockedBelow: 0 })).toBeNull()
  })

  it("leaves anyone else's approved PR as its progress says", () => {
    expect(rowStatus({ progress: progressOf('done'), blockedBelow: 1 })).toEqual({ label: 'x', tone: 'done' })
  })
})

describe('threadsLabel', () => {
  it('names each count that is there', () => {
    expect(threadsLabel(2, 3)).toBe('2 waiting on your reply · 3 unresolved')
    expect(threadsLabel(0, 3)).toBe('3 unresolved')
    expect(threadsLabel(1, 0)).toBe('1 waiting on your reply')
    expect(threadsLabel(0, 0)).toBe('')
  })
})
