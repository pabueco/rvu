import { describe, expect, it } from 'vitest'
import { approvalStage, prApproval, viewerApprovals } from './approval'
import type { Reviewer, ReviewerState } from './reviewers'
import type { CheckSummary, ConvEvent, PrSignals, PullSnapshot } from './types'

const person = (name: string, state: ReviewerState, at = 't1'): Reviewer => ({ name, kind: 'user', state, at })
const checks = (state: CheckSummary['state']): CheckSummary => ({
  state,
  total: 1,
  passed: state === 'success' ? 1 : 0,
  failed: state === 'failure' ? 1 : 0,
  cancelled: state === 'cancelled' ? 1 : 0,
  pending: state === 'pending' ? 1 : 0,
  waiting: state === 'waiting' ? 1 : 0,
})
const pr = (signals: Partial<PrSignals> = {}) =>
  ({ pr: { signals: { reviewDecision: null, mergeable: 'mergeable', checks: null, ...signals } } }) as Pick<
    PullSnapshot,
    'pr'
  >

describe('approvalStage', () => {
  const approved = [person('lucy', 'approved')]

  it('is ready once approved with nothing in the way', () => {
    expect(approvalStage(pr(), approved, true)).toBe('ready')
    expect(approvalStage(pr({ checks: checks('success') }), approved, true)).toBe('ready')
  })

  it('says what stands in the way', () => {
    expect(approvalStage(pr({ checks: checks('pending') }), approved, true)).toBe('checks_running')
    expect(approvalStage(pr({ checks: checks('waiting') }), approved, true)).toBe('checks_waiting')
    expect(approvalStage(pr({ checks: checks('failure') }), approved, true)).toBe('checks_failing')
    expect(approvalStage(pr({ checks: checks('cancelled') }), approved, true)).toBe('checks_failing')
    expect(approvalStage(pr({ mergeable: 'conflicting', checks: checks('failure') }), approved, true)).toBe('conflicts')
  })

  it("isn't approved while anyone asks for changes", () => {
    expect(
      approvalStage(pr({ reviewDecision: 'approved' }), [...approved, person('ben', 'changes_requested')], true),
    ).toBeNull()
  })

  it("isn't approved when the host wants more, or nobody approved", () => {
    expect(approvalStage(pr({ reviewDecision: 'review_required' }), approved, true)).toBeNull()
    expect(approvalStage(pr(), [person('ben', 'commented')], false)).toBeNull()
  })

  it("waits for everyone asked, unless told the host's word is enough", () => {
    const someoneLeft = [...approved, person('ben', 'requested')]
    expect(approvalStage(pr({ reviewDecision: 'approved' }), someoneLeft, true)).toBeNull()
    expect(approvalStage(pr({ reviewDecision: 'approved' }), someoneLeft, false)).toBe('ready')
  })

  it('takes a single approval where the host requires none, once told not to wait', () => {
    const someoneLeft = [...approved, person('ben', 'requested')]
    expect(approvalStage(pr(), someoneLeft, true)).toBeNull()
    expect(approvalStage(pr(), someoneLeft, false)).toBe('ready')
  })
})

describe('prApproval and viewerApprovals', () => {
  const viewer = { login: 'me', teams: [] }
  const rules = { reviewBots: [], requireAllApprovals: true }
  const approve = (login: string, at: string, kind: 'user' | 'bot' = 'user') =>
    ({ id: `${login}${at}`, kind: 'review', actor: { login, kind }, reviewState: 'APPROVED', at }) as ConvEvent
  const snapshot = ({
    number = 1,
    author = 'me',
    events = [],
    isDraft = false,
    signals = {},
    base = 'main',
  }: {
    number?: number
    author?: string
    events?: ConvEvent[]
    isDraft?: boolean
    signals?: Partial<PrSignals>
    base?: string
  } = {}) =>
    ({
      pr: {
        key: `o/r#${number}`,
        repo: 'o/r',
        number,
        author: { login: author, kind: 'user' },
        isDraft,
        isCrossRepository: false,
        status: 'open',
        merged: false,
        reviewRequests: [],
        baseRef: base,
        baseOid: 'base',
        headRef: `b${number}`,
        headOid: 'h1',
        createdAt: 't0',
        updatedAt: 't9',
        signals: { reviewDecision: null, mergeable: 'mergeable', checks: null, ...signals },
      },
      events,
    }) as unknown as PullSnapshot

  it("dates the viewer's approved PR by its latest approval, and says whose it is", () => {
    expect(prApproval(snapshot({ events: [approve('lucy', 't1'), approve('ben', 't3')] }), viewer, rules)).toEqual({
      stage: 'ready',
      at: 't3',
      by: 'ben',
      headOid: 'h1',
    })
  })

  it("dates it by an approval that isn't counted, or the PR's opening, never its last update", () => {
    const byBot = snapshot({ events: [approve('bot', 't2', 'bot')], signals: { reviewDecision: 'approved' } })
    expect(prApproval(byBot, viewer, rules)?.at).toBe('t2')
    expect(prApproval(snapshot({ signals: { reviewDecision: 'approved' } }), viewer, rules)).toMatchObject({
      at: 't0',
      by: null,
    })
  })

  it("is only for the viewer's own open PRs", () => {
    const events = [approve('lucy', 't1')]
    expect(prApproval(snapshot({ author: 'evan', events }), viewer, rules)).toBeNull()
    expect(prApproval(snapshot({ events, isDraft: true }), viewer, rules)).toBeNull()
  })

  it("makes it the viewer's move unless checks are running", () => {
    const running = snapshot({ events: [approve('lucy', 't1')], signals: { checks: checks('pending') } })
    const failing = snapshot({ number: 2, events: [approve('lucy', 't1')], signals: { checks: checks('failure') } })
    const waiting = snapshot({ number: 3, events: [approve('lucy', 't1')], signals: { checks: checks('waiting') } })
    const approvals = viewerApprovals([running, failing, waiting], viewer, rules)
    expect(approvals.get('o/r#1')).toMatchObject({ approval: { stage: 'checks_running' }, mergeTurn: null })
    expect(approvals.get('o/r#2')?.mergeTurn?.stage).toBe('checks_failing')
    expect(approvals.get('o/r#3')?.mergeTurn?.stage).toBe('checks_waiting')
  })

  it('lets a ready PR wait for the PRs under it, as the Overview does', () => {
    const below = (signals: Partial<PrSignals>) => snapshot({ number: 1, events: [approve('lucy', 't1')], signals })
    const above = snapshot({ number: 2, base: 'b1', events: [approve('lucy', 't1')] })
    const turnAbove = (under: PullSnapshot) =>
      viewerApprovals([under, above], viewer, rules).get('o/r#2')?.mergeTurn?.stage ?? null
    expect(turnAbove(below({}))).toBe('ready')
    expect(turnAbove(below({ checks: checks('pending') }))).toBeNull()
    expect(turnAbove(snapshot({ number: 1, author: 'evan', events: [approve('lucy', 't1')] }))).toBeNull()
  })

  it("still makes a stacked PR's failing checks the viewer's move", () => {
    const below = snapshot({ number: 1 })
    const above = snapshot({
      number: 2,
      base: 'b1',
      events: [approve('lucy', 't1')],
      signals: { checks: checks('failure') },
    })
    expect(viewerApprovals([below, above], viewer, rules).get('o/r#2')?.mergeTurn?.stage).toBe('checks_failing')
  })
})
