import { describe, expect, it } from 'vitest'
import { reviewLabel } from './prStatus'
import { reviewerDetail, reviewers, type Reviewer } from './reviewers'
import type { ConvEvent, PullRequest, ReviewRequest } from './types'

const pr = (reviewRequests: ReviewRequest[] = []) =>
  ({ author: { login: 'Author', kind: 'user' }, reviewRequests, signals: null }) as unknown as PullRequest
const review = (login: string, reviewState: string, at: string, kind: 'user' | 'bot' = 'user') =>
  ({ kind: 'review', actor: { login, kind }, reviewState, at }) as ConvEvent

const states = (list: Reviewer[]) => list.map(r => `${r.name}:${r.state}`)

describe('reviewers', () => {
  it('lists pending requests and everyone who reviewed, blocking first', () => {
    const { people } = reviewers({
      pr: pr([
        { kind: 'user', login: 'c' },
        { kind: 'team', slug: 'o/devs' },
      ]),
      events: [review('a', 'APPROVED', '1'), review('b', 'CHANGES_REQUESTED', '2')],
      reviewRequestedAt: { c: 't' },
      reviewRequestedBy: { c: 'author' },
    })
    expect(states(people)).toEqual(['b:changes_requested', 'c:requested', 'o/devs:requested', 'a:approved'])
    expect(people.find(r => r.name === 'c')).toMatchObject({ kind: 'user', at: 't', requestedBy: 'author' })
    expect(people.find(r => r.name === 'o/devs')).toMatchObject({ kind: 'team' })
  })

  it('keeps a request open after a lone inline comment, but not after a comment review', () => {
    const asked = { pr: pr([{ kind: 'user', login: 'c' }]), reviewRequestedAt: { c: '1' } }
    const inline = review('c', 'COMMENTED', '2')
    const commented = { ...inline, body: 'Some thoughts' }
    expect(states(reviewers({ ...asked, events: [inline] }).people)).toEqual(['c:requested'])
    expect(states(reviewers({ ...asked, events: [commented] }).people)).toEqual(['c:commented'])
  })

  it('leaves out the author, whose thread replies are reviews too', () => {
    expect(reviewers({ pr: pr(), events: [review('author', 'COMMENTED', '1')] }).people).toEqual([])
  })

  it('keeps a verdict over a later comment, but not over a later verdict', () => {
    const events = [
      review('a', 'APPROVED', '1'),
      review('a', 'COMMENTED', '2'),
      review('b', 'APPROVED', '1'),
      review('b', 'CHANGES_REQUESTED', '3'),
    ]
    expect(states(reviewers({ pr: pr(), events }).people)).toEqual(['b:changes_requested', 'a:approved'])
  })

  it('shows someone asked again as pending', () => {
    const { people } = reviewers({ pr: pr([{ kind: 'user', login: 'A' }]), events: [review('a', 'APPROVED', '1')] })
    expect(states(people)).toEqual(['a:requested'])
    const again = reviewers({
      pr: pr([{ kind: 'user', login: 'A' }]),
      events: [review('a', 'APPROVED', '1')],
      reviewRequestedAt: { a: '2' },
    })
    expect(states(again.people)).toEqual(['a:requested'])
  })

  it('takes a request older than the review as answered, though the host still lists it', () => {
    const { people } = reviewers({
      pr: pr([{ kind: 'user', login: 'A' }]),
      events: [review('a', 'APPROVED', '2')],
      reviewRequestedAt: { a: '1' },
    })
    expect(states(people)).toEqual(['a:approved'])
  })

  it('sets bots apart, unless they count', () => {
    const events = [review('coderabbit', 'CHANGES_REQUESTED', '1', 'bot')]
    expect(reviewers({ pr: pr(), events })).toMatchObject({ people: [], bots: [{ name: 'coderabbit' }] })
    expect(reviewers({ pr: pr(), events }, ['CodeRabbit'])).toMatchObject({
      people: [{ name: 'coderabbit' }],
      bots: [],
    })
  })
})

describe('reviewLabel', () => {
  const r = (state: Reviewer['state']): Reviewer => ({ name: state, kind: 'user', state, at: null })

  it('keeps the plain status for a single reviewer', () => {
    expect(reviewLabel('approved', [r('approved')])).toBe('Approved')
    expect(reviewLabel('review_requested', [r('requested')])).toBe('Review requested')
  })

  it('counts approvals among several reviewers', () => {
    expect(reviewLabel('review_required', [r('approved'), r('requested')])).toBe('1/2 approved')
    expect(reviewLabel('approved', [r('approved'), r('approved')])).toBe('2/2 approved')
  })

  it('only counts reviews when verdicts disagree', () => {
    expect(reviewLabel('changes_requested', [r('approved'), r('changes_requested'), r('requested')])).toBe('2 reviews')
    expect(reviewLabel('changes_requested', [r('changes_requested'), r('requested')])).toBe('Changes requested')
  })

  it("counts plain comments when there's no status", () => {
    expect(reviewLabel(null, [r('commented')])).toBe('1 review')
    expect(reviewLabel(null, [])).toBeNull()
  })
})

describe('reviewerDetail', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const hoursBefore = (hours: number) => new Date(now - hours * 3_600_000).toISOString()

  it('says who asked for a pending request', () => {
    const asked: Reviewer = { name: 'bob', kind: 'user', state: 'requested', at: hoursBefore(1), requestedBy: 'sam' }
    expect(reviewerDetail(asked, now)).toBe('Requested by @sam · 1h')
  })

  it('leaves out who asked once they reviewed', () => {
    const reviewed: Reviewer = {
      name: 'bob',
      kind: 'user',
      state: 'changes_requested',
      at: hoursBefore(48),
      requestedBy: 'sam',
    }
    expect(reviewerDetail(reviewed, now)).toBe('Changes requested · 2d')
  })

  it('leaves out the time without one', () => {
    expect(reviewerDetail({ name: 'bob', kind: 'user', state: 'requested', at: null }, now)).toBe('Requested')
  })
})
