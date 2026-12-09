import { describe, expect, it } from 'vitest'
import type { ApprovalStage } from '../domain/approval'
import type { ProgressTone } from '../domain/prProgress'
import type { Reviewer, ReviewerState } from '../domain/reviewers'
import type { CheckSummary, PullRequest } from '../domain/types'
import { pr } from '../testing/builders'
import { prSteps, rowStatus, stackSteps, threadsLabel, trackLeft, type StepPr } from './prSteps'

const passingChecks: CheckSummary = { state: 'success', total: 2, passed: 2, failed: 0, cancelled: 0, pending: 0 }
const failingChecks: CheckSummary = { state: 'failure', total: 2, passed: 1, failed: 1, cancelled: 0, pending: 0 }
const runningChecks: CheckSummary = { state: 'pending', total: 2, passed: 1, failed: 0, cancelled: 0, pending: 1 }

function person(name: string, state: ReviewerState): Reviewer {
  return { name, kind: 'user', state, at: null }
}

function stepPr({
  signals = null,
  people,
  tone,
  approval = null,
  blockedBelow = 0,
}: {
  signals?: PullRequest['signals']
  people?: Reviewer[]
  tone?: ProgressTone
  approval?: ApprovalStage | null
  blockedBelow?: number
}): StepPr {
  const progress =
    people || tone ? { tone: tone ?? 'waiting', label: 'x', people: people ?? [], waitingOn: [], since: null } : null
  return { pr: pr(1, { signals }), progress, approval, blockedBelow }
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

  it('fills the checks bar by their state', () => {
    const checks = (state: CheckSummary['state']) =>
      prSteps(
        stepPr({
          signals: {
            reviewDecision: null,
            mergeable: 'mergeable',
            checks: { state, total: 8, passed: 8, failed: 2, cancelled: 1, pending: 5, waiting: 1 },
          },
        }),
      ).checks
    expect(checks('success')).toMatchObject({ parts: [{ tone: 'passed', share: 1 }], tooltip: '8 checks passed' })
    expect(checks('failure')).toMatchObject({ parts: [{ tone: 'failing', share: 1 }], tooltip: '2 failing' })
    expect(checks('cancelled')).toMatchObject({ parts: [{ tone: 'failing', share: 1 }], tooltip: '1 cancelled' })
    expect(checks('pending')).toMatchObject({ parts: [{ tone: 'running', share: 0.5 }], tooltip: '5 running' })
    expect(checks('waiting')).toMatchObject({ parts: [{ tone: 'waiting', share: 1 }], tooltip: '1 waiting' })
  })

  it("says conflicts on anyone's PR, before anything else", () => {
    const { merge } = prSteps(
      stepPr({ approval: 'ready', signals: { reviewDecision: 'approved', mergeable: 'conflicting', checks: null } }),
    )
    expect(merge).toEqual({ parts: [{ tone: 'conflicts', share: 1 }], outlined: false, tooltip: 'Conflicts with main' })
  })

  it('fills the merge bar when nothing below holds it back', () => {
    expect(prSteps(stepPr({ approval: 'ready' })).merge).toEqual({
      parts: [{ tone: 'ready', share: 1 }],
      outlined: false,
      tooltip: 'Ready to merge',
    })
  })

  it('outlines the merge bar while PRs below are not ready', () => {
    expect(prSteps(stepPr({ approval: 'ready', blockedBelow: 2 })).merge).toEqual({
      parts: [{ tone: 'ready', share: 1 }],
      outlined: true,
      tooltip: 'Can merge once the 2 below it are ready',
    })
    expect(prSteps(stepPr({ approval: 'ready', blockedBelow: 1 })).merge.tooltip).toBe(
      'Can merge once the PR below it is ready',
    )
  })

  it('leaves the merge bar empty until ready, saying how far it got', () => {
    expect(prSteps(stepPr({ approval: 'checks_running' })).merge).toEqual({
      parts: [],
      outlined: false,
      tooltip: 'Approved · checks running',
    })
    expect(prSteps(stepPr({})).merge.tooltip).toBe('Not approved yet')
  })

  it("says a draft can't merge, however approved", () => {
    const draft = { ...stepPr({ people: [person('a', 'approved')] }), pr: pr(1, { isDraft: true }) }
    expect(prSteps(draft).merge).toEqual({ parts: [], outlined: false, tooltip: 'Draft, so it can’t merge yet' })
  })

  it('has empty steps before anything is known', () => {
    expect(prSteps(stepPr({}))).toEqual({
      review: { parts: [], outlined: false, tooltip: 'No reviewers yet' },
      checks: { parts: [], outlined: false, tooltip: 'No checks' },
      merge: { parts: [], outlined: false, tooltip: 'Not approved yet' },
    })
  })
})

describe('stackSteps', () => {
  // Changes requested, failing and conflicting; approved, ready and passing; the same, but blocked below; nothing known.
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
      blockedBelow: 1,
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
        outlined: false,
        tooltip: '2 of 4 PRs approved, changes requested on 1',
      },
      checks: {
        parts: [
          { tone: 'failing', share: 0.25 },
          { tone: 'passed', share: 0.5 },
        ],
        outlined: false,
        tooltip: 'Checks failing on 1 of 4 PRs',
      },
      merge: {
        parts: [
          { tone: 'conflicts', share: 0.25 },
          { tone: 'ready', share: 0.25 },
        ],
        outlined: false,
        tooltip: '1 PR has conflicts · 1 PR can merge',
      },
    })
  })

  it('adds up only what is known', () => {
    expect(stackSteps([stepPr({}), stepPr({})]).merge.tooltip).toBe('None can merge yet')
    expect(stackSteps([stepPr({}), stepPr({})]).review.tooltip).toBe('0 of 2 PRs approved')
  })

  it('says when every PR passes', () => {
    const passes = stepPr({ signals: { reviewDecision: null, mergeable: 'mergeable', checks: passingChecks } })
    const runs = stepPr({ signals: { reviewDecision: null, mergeable: 'mergeable', checks: runningChecks } })
    expect(stackSteps([passes, passes]).checks.tooltip).toBe('Checks pass on every PR')
    expect(stackSteps([passes, runs]).checks.tooltip).toBe('Checks pass on 1 of 2 PRs')
  })

  it('says when no PR has checks', () => {
    expect(stackSteps([stepPr({}), stepPr({})]).checks).toEqual({ parts: [], outlined: false, tooltip: 'No checks' })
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
    expect(rowStatus(stepPr({ tone: 'ready', blockedBelow: 2 }))).toEqual({
      label: 'Ready once the 2 below are',
      tone: 'done',
    })
    expect(rowStatus(stepPr({ tone: 'ready', blockedBelow: 1 }))).toEqual({
      label: 'Ready once the PR below is',
      tone: 'done',
    })
  })

  it('is the progress otherwise', () => {
    expect(rowStatus(stepPr({ tone: 'ready' }))).toEqual({ label: 'x', tone: 'ready' })
    expect(rowStatus(stepPr({}))).toBeNull()
  })

  it("leaves anyone else's approved PR as its progress says", () => {
    expect(rowStatus(stepPr({ tone: 'done', blockedBelow: 1 }))).toEqual({ label: 'x', tone: 'done' })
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
