import { describe, expect, it } from 'vitest'
import { checksLabel, prState, reviewStatus } from './prStatus'
import type { ConvEvent, PrSignals, PullRequest } from './types'

describe('prState', () => {
  const pr = (extra: Partial<PullRequest>) => ({ status: 'open', merged: false, isDraft: false, ...extra }) as PullRequest

  it('tells the four states apart', () => {
    expect(prState(pr({}))).toBe('open')
    expect(prState(pr({ isDraft: true }))).toBe('draft')
    expect(prState(pr({ status: 'closed' }))).toBe('closed')
    expect(prState(pr({ status: 'closed', merged: true }))).toBe('merged')
  })

  it('doesn\'t call a merged PR a draft', () => {
    expect(prState(pr({ status: 'closed', merged: true, isDraft: true }))).toBe('merged')
  })
})

describe('reviewStatus', () => {
  const noDecision: PrSignals = { reviewDecision: null, mergeable: 'unknown', checks: null }
  const pr = (extra: Partial<PullRequest> = {}) => ({ reviewRequests: [], signals: noDecision, ...extra }) as PullRequest
  const review = (login: string, reviewState: string, at: string) =>
    ({ kind: 'review', actor: { login, kind: 'user' }, reviewState, at }) as ConvEvent

  it('prefers the host\'s decision', () => {
    const signals: PrSignals = { ...noDecision, reviewDecision: 'review_required' }
    expect(reviewStatus({ pr: pr({ signals }), events: [review('a', 'APPROVED', '1')] })).toBe('review_required')
  })

  it('falls back to the reviews when the host has no decision', () => {
    expect(reviewStatus({ pr: pr(), events: [review('a', 'APPROVED', '1')] })).toBe('approved')
  })

  it('lets one person\'s changes requested outweigh another\'s approval', () => {
    const events = [review('a', 'APPROVED', '2'), review('b', 'CHANGES_REQUESTED', '1')]
    expect(reviewStatus({ pr: pr(), events })).toBe('changes_requested')
  })

  it('uses each reviewer\'s latest verdict', () => {
    const events = [review('a', 'APPROVED', '2'), review('a', 'CHANGES_REQUESTED', '1')]
    expect(reviewStatus({ pr: pr(), events })).toBe('approved')
  })

  it('doesn\'t let a comment overturn a verdict', () => {
    const events = [review('a', 'APPROVED', '1'), review('a', 'COMMENTED', '2')]
    expect(reviewStatus({ pr: pr(), events })).toBe('approved')
  })

  it('drops a dismissed verdict', () => {
    const events = [review('a', 'APPROVED', '1'), review('a', 'DISMISSED', '2')]
    expect(reviewStatus({ pr: pr(), events })).toBeNull()
  })

  it('reports a pending request, and nothing without one', () => {
    expect(reviewStatus({ pr: pr({ reviewRequests: [{ kind: 'user', login: 'a' }] }), events: [] })).toBe('review_requested')
    expect(reviewStatus({ pr: pr(), events: [] })).toBeNull()
    expect(reviewStatus({ pr: pr({ signals: null }), events: [] })).toBeNull()
  })
})

describe('checksLabel', () => {
  it('says what\'s most useful for each state', () => {
    expect(checksLabel({ state: 'success', total: 1, failed: 0, pending: 0 })).toBe('1 check passed')
    expect(checksLabel({ state: 'success', total: 12, failed: 0, pending: 0 })).toBe('12 checks passed')
    expect(checksLabel({ state: 'failure', total: 12, failed: 2, pending: 3 })).toBe('2 failing')
    expect(checksLabel({ state: 'pending', total: 12, failed: 0, pending: 3 })).toBe('3 running')
  })

  it('stays honest when the counts don\'t explain the state', () => {
    expect(checksLabel({ state: 'failure', total: 1, failed: 0, pending: 0 })).toBe('Checks failing')
    expect(checksLabel({ state: 'pending', total: 1, failed: 0, pending: 0 })).toBe('Checks running')
  })
})
