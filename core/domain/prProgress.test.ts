import { describe, expect, it } from 'vitest'
import { prProgress, weakestTone, type ProgressContext } from './prProgress'
import type { PrRole } from './roles'
import type { CheckSummary, ConvEvent, PrSignals, PullRequest, PullSnapshot, ReviewRequest } from './types'

const viewer = { login: 'me', teams: ['o/devs'] }

const review = (login: string, reviewState: string, at: string, kind: 'user' | 'bot' = 'user') =>
  ({ kind: 'review', actor: { login, kind }, reviewState, at }) as ConvEvent
const push = (at: string) => ({ kind: 'push', at, actor: null }) as ConvEvent
const user = (login: string): ReviewRequest => ({ kind: 'user', login })
const team = (slug: string): ReviewRequest => ({ kind: 'team', slug })

const noSignals: PrSignals = { reviewDecision: null, mergeable: 'mergeable', checks: null }
const passing: CheckSummary = { state: 'success', total: 1, passed: 1, failed: 0, cancelled: 0, pending: 0 }
const failing: CheckSummary = { state: 'failure', total: 1, passed: 0, failed: 1, cancelled: 0, pending: 0 }
const running: CheckSummary = { state: 'pending', total: 1, passed: 0, failed: 0, cancelled: 0, pending: 1 }
const stuck: CheckSummary = { state: 'waiting', total: 1, passed: 0, failed: 0, cancelled: 0, pending: 0, waiting: 1 }

interface Case {
  author?: string
  requests?: ReviewRequest[]
  requestedAt?: Record<string, string>
  events?: ConvEvent[]
  signals?: Partial<PrSignals> | null
  isDraft?: boolean
  loaded?: boolean
  pendingComments?: number
}

function snapshot({
  author = 'me',
  requests = [],
  requestedAt,
  events = [],
  signals = {},
  isDraft = false,
  loaded = true,
  pendingComments = 0,
}: Case) {
  return {
    pr: {
      author: { login: author, kind: 'user' },
      isDraft,
      status: 'open',
      merged: false,
      reviewRequests: requests,
      signals: signals && { ...noSignals, ...signals },
    } as unknown as PullRequest,
    events,
    reviewRequestedAt: requestedAt,
    detailUpdatedAt: loaded ? 't' : null,
    pendingReview: pendingComments
      ? {
          id: 'PRR',
          comments: Array.from({ length: pendingComments }, (_, i) => ({
            id: `c${i}`,
            threadKey: null,
            path: 'a.ts',
            line: 1,
            body: '',
            bodyHtml: '',
            url: '',
          })),
        }
      : null,
  } satisfies Partial<PullSnapshot>
}

const label = (c: Case, role: PrRole, extra: Partial<ProgressContext> = {}) =>
  prProgress(snapshot(c), { viewer, role, needsYou: 0, ...extra })

const mine = (c: Case, extra?: Partial<ProgressContext>) => label(c, 'mine', extra)
const reviewing = (c: Case, extra?: Partial<ProgressContext>) => label({ author: 'evan', ...c }, 'reviewing', extra)
const other = (c: Case) => label({ author: 'evan', ...c }, 'other')

describe('prProgress for the author', () => {
  it('calls a draft a draft, whatever else is going on', () => {
    expect(mine({ isDraft: true, events: [review('lucy', 'CHANGES_REQUESTED', '1')] })).toMatchObject({
      tone: 'draft',
      label: 'Draft',
    })
  })

  it('puts changes requested first, over any approval', () => {
    const events = [review('lucy', 'APPROVED', '1'), review('ben', 'CHANGES_REQUESTED', '2')]
    expect(mine({ events })).toMatchObject({ tone: 'blocked', label: 'Changes requested by ben' })
  })

  it('names who left feedback that needs a reply', () => {
    const events = [review('lucy', 'COMMENTED', '1')]
    expect(mine({ events, requests: [user('ben')] }, { needsYou: 2 })).toMatchObject({
      tone: 'action',
      label: 'Feedback from lucy',
    })
    expect(mine({ requests: [user('ben')] }, { needsYou: 1 })?.label).toBe('New feedback')
  })

  it("stays ready to merge when an approval's message needs a reply", () => {
    const events = [review('evan', 'APPROVED', '1'), review('bot', 'COMMENTED', '1', 'bot')]
    expect(mine({ events }, { needsYou: 1 })).toMatchObject({ tone: 'ready', label: 'Ready to merge' })
  })

  it('asks for reviewers when there are none', () => {
    expect(mine({})).toMatchObject({ tone: 'action', label: 'No reviewers yet' })
  })

  it('waits for everyone asked, and anyone who only commented', () => {
    expect(mine({ requests: [user('lucy'), user('ben')] })).toMatchObject({
      tone: 'waiting',
      label: 'Waiting for lucy, ben',
    })
    expect(mine({ requests: [user('ben')], events: [review('lucy', 'COMMENTED', '1')] })?.label).toBe(
      'Waiting for ben, lucy',
    )
    expect(mine({ requests: [user('a'), user('b'), user('c')] })?.label).toBe('Waiting for 3 reviewers')
  })

  it('names a team without its org', () => {
    expect(mine({ requests: [team('o/devs')] })?.label).toBe('Waiting for devs')
  })

  it('counts approvals while others are still to answer', () => {
    const events = [review('lucy', 'APPROVED', '1')]
    expect(mine({ events, requests: [user('ben')] })).toMatchObject({
      tone: 'waiting',
      label: 'Waiting for ben · 1/2 approved',
    })
  })

  it('waits again for someone asked to look again after requesting changes', () => {
    const events = [review('lucy', 'CHANGES_REQUESTED', '1')]
    expect(mine({ events, requests: [user('lucy')] })?.label).toBe('Waiting for lucy')
  })

  it('is ready to merge once approved with nothing in the way', () => {
    const events = [review('lucy', 'APPROVED', '1')]
    expect(mine({ events, signals: { checks: passing } })).toMatchObject({ tone: 'ready', label: 'Ready to merge' })
    expect(mine({ events })?.label).toBe('Ready to merge')
  })

  it("is the author's move when approved but checks fail or the branch conflicts", () => {
    const events = [review('lucy', 'APPROVED', '1')]
    expect(mine({ events, signals: { checks: failing } })).toMatchObject({
      tone: 'action',
      label: 'Approved · checks failing',
      approved: true,
    })
    expect(mine({ events, signals: { mergeable: 'conflicting' } })).toMatchObject({
      tone: 'action',
      label: 'Approved · conflicts',
      approved: true,
    })
  })

  it('waits on checks still running once approved', () => {
    const events = [review('lucy', 'APPROVED', '1')]
    expect(mine({ events, signals: { checks: running } })).toMatchObject({
      tone: 'waiting',
      label: 'Approved · checks running',
      waitingOn: [],
      waitingOnChecks: true,
    })
  })

  it("makes checks that won't move on their own the author's move once approved", () => {
    const events = [review('lucy', 'APPROVED', '1')]
    const progress = mine({ events, signals: { checks: stuck } })
    expect(progress).toMatchObject({ tone: 'action', label: 'Approved · checks waiting', approved: true })
    expect(progress?.waitingOnChecks).toBeUndefined()
  })

  it("goes by the host's approval without waiting for everyone, when told not to", () => {
    const c = {
      events: [review('lucy', 'APPROVED', '1')],
      requests: [user('ben')],
      signals: { reviewDecision: 'approved' as const },
    }
    expect(mine(c)?.label).toBe('Waiting for ben · 1/2 approved')
    expect(mine(c, { requireAllApprovals: false })?.label).toBe('Ready to merge')
  })

  it('trusts the host when it wants more approvals', () => {
    const events = [review('lucy', 'APPROVED', '1')]
    expect(mine({ events, signals: { reviewDecision: 'review_required' } })).toMatchObject({
      tone: 'action',
      label: 'Needs another approval',
    })
  })

  it('leaves out bot reviews, unless they count', () => {
    const events = [review('bot', 'APPROVED', '1', 'bot')]
    expect(mine({ events })?.label).toBe('No reviewers yet')
    expect(mine({ events }, { reviewBots: ['bot'] })?.label).toBe('Ready to merge')
  })

  it('lists everyone for the tooltip', () => {
    const progress = mine({ events: [review('lucy', 'APPROVED', '1')], requests: [user('ben')] })
    expect(progress?.people.map(r => `${r.name}:${r.state}`)).toEqual(['ben:requested', 'lucy:approved'])
  })
})

describe('prProgress for a reviewer', () => {
  it("reminds of a review with comments that isn't submitted, before anything else", () => {
    expect(reviewing({ requests: [user('me')], pendingComments: 2 })).toMatchObject({
      tone: 'action',
      label: '2 pending, not submitted',
    })
    expect(reviewing({ events: [review('me', 'APPROVED', '1')], pendingComments: 1 })?.label).toBe(
      '1 pending, not submitted',
    )
  })

  it('asks for a first review, directly or through a team', () => {
    expect(reviewing({ requests: [user('me')] })).toMatchObject({ tone: 'action', label: 'Your review' })
    expect(reviewing({ requests: [team('o/devs')] })?.label).toBe('Your review')
  })

  it('tells a second request apart from the first', () => {
    const events = [review('me', 'CHANGES_REQUESTED', '1')]
    expect(reviewing({ events, requests: [user('me')] })).toMatchObject({
      tone: 'action',
      label: 'Re-review requested',
    })
    expect(reviewing({ events, requests: [user('me')], requestedAt: { me: '2' } })?.label).toBe('Re-review requested')
  })

  it('still asks for the first review after a lone inline comment, which GitHub files as an empty review', () => {
    const events = [review('me', 'COMMENTED', '2')]
    expect(reviewing({ events, requests: [user('me')], requestedAt: { me: '1' } })).toMatchObject({
      tone: 'action',
      label: 'Your review',
    })
  })

  it('shows an approval at once, while the host still lists the answered request', () => {
    const events = [review('me', 'APPROVED', '2')]
    expect(reviewing({ events, requests: [user('me')], requestedAt: { me: '1' } })).toMatchObject({
      tone: 'done',
      label: 'Approved',
    })
  })

  it('goes by the viewer’s own review once a team request is answered', () => {
    const events = [review('me', 'APPROVED', '1')]
    expect(reviewing({ events, requests: [team('o/devs')] })?.label).toBe('You approved · waiting for devs')
  })

  it('says the author replied when a thread needs the viewer', () => {
    const events = [review('me', 'COMMENTED', '1')]
    expect(reviewing({ events }, { needsYou: 1 })).toMatchObject({ tone: 'action', label: 'evan replied' })
  })

  it('waits for the author after a review, also once they push', () => {
    const asked = [review('me', 'CHANGES_REQUESTED', '2')]
    expect(reviewing({ events: [push('1'), ...asked] })).toMatchObject({ tone: 'waiting', label: 'Waiting for evan' })
    expect(reviewing({ events: [...asked, push('3')] })).toMatchObject({ tone: 'waiting', label: 'Waiting for evan' })
    expect(reviewing({ events: [review('me', 'COMMENTED', '1'), push('2')] })?.label).toBe('Waiting for evan')
  })

  it('needs the viewer again once the author pushes after a dismissed approval', () => {
    const dismissed = [review('me', 'DISMISSED', '1')]
    expect(reviewing({ events: dismissed })).toMatchObject({ tone: 'waiting', label: 'Waiting for evan' })
    expect(reviewing({ events: [...dismissed, push('2')] })).toMatchObject({
      tone: 'action',
      label: 'Updated since your review',
    })
  })

  it('is done after approving, saying who is still to answer', () => {
    const events = [review('me', 'APPROVED', '1')]
    expect(reviewing({ events, requests: [user('ben')] })).toMatchObject({
      tone: 'done',
      label: 'You approved · waiting for ben',
    })
    expect(reviewing({ events })).toMatchObject({ tone: 'done', label: 'Approved' })
    expect(reviewing({ events: [...events, push('2')] })?.label).toBe('Approved')
  })
})

describe('prProgress for someone following along', () => {
  it('states facts, never the viewer’s move', () => {
    expect(other({ requests: [user('ben')] })).toMatchObject({ tone: 'waiting', label: 'Waiting for review' })
    expect(other({ events: [review('lucy', 'CHANGES_REQUESTED', '1')] })).toMatchObject({
      tone: 'blocked',
      label: 'Changes requested by lucy',
    })
    expect(other({ events: [review('lucy', 'APPROVED', '1')], requests: [user('ben')] })?.label).toBe('1/2 approved')
    expect(other({ events: [review('lucy', 'APPROVED', '1')] })?.label).toBe('Approved')
    expect(other({})).toBeNull()
  })
})

describe('who a PR waits for', () => {
  it('names the reviewers an author waits for', () => {
    expect(mine({ requests: [user('lucy'), team('o/devs')] })?.waitingOn).toEqual(['lucy', 'devs'])
  })

  it('names the author when a reviewer waits for a push', () => {
    expect(reviewing({ events: [review('me', 'CHANGES_REQUESTED', '1')] })?.waitingOn).toEqual(['evan'])
  })

  it("names the author of someone else's PR with changes requested, but not the viewer", () => {
    const events = [review('lucy', 'CHANGES_REQUESTED', '1')]
    expect(other({ events })?.waitingOn).toEqual(['evan'])
    expect(mine({ events })?.waitingOn).toEqual([])
  })

  it('names who a followed PR waits for when asked to, as stacks do', () => {
    expect(other({ requests: [user('ben')] })?.waitingOn).toEqual(['ben'])
    const named = label({ author: 'evan', requests: [user('ben')] }, 'other', { namesWaiting: true })
    expect(named).toMatchObject({ tone: 'waiting', label: 'Waiting for ben' })
  })

  it("makes asking for reviewers the author's move, when asked to name who it waits for", () => {
    expect(other({})).toBeNull()
    expect(label({ author: 'evan' }, 'other', { namesWaiting: true })).toMatchObject({
      tone: 'waiting',
      label: 'No reviewers yet',
      waitingOn: ['evan'],
    })
  })

  it("is empty when it's the viewer's move", () => {
    expect(reviewing({ requests: [user('me')] })?.waitingOn).toEqual([])
  })
})

describe('since when a PR has stood where it is', () => {
  it('goes by when the reviewer was asked', () => {
    expect(reviewing({ requests: [user('me')], requestedAt: { me: 't3' } })?.since).toBe('t3')
    expect(mine({ requests: [user('lucy'), user('ben')], requestedAt: { lucy: 't4', ben: 't2' } })?.since).toBe('t2')
  })

  it('goes by the verdict that brought it there', () => {
    expect(mine({ events: [review('lucy', 'APPROVED', 't1'), review('ben', 'APPROVED', 't5')] })?.since).toBe('t5')
    expect(mine({ events: [review('lucy', 'CHANGES_REQUESTED', 't2')] })?.since).toBe('t2')
    expect(reviewing({ events: [review('me', 'CHANGES_REQUESTED', 't3')] })?.since).toBe('t3')
  })

  it('goes by the push that wants another look', () => {
    expect(reviewing({ events: [review('me', 'DISMISSED', 't3'), push('t6')] })?.since).toBe('t6')
  })

  it("goes by the longest-waiting thread when replies are the viewer's move", () => {
    expect(mine({ requests: [user('ben')] }, { needsYou: 2, needsYouSince: 't1' })?.since).toBe('t1')
  })

  it('says nothing for a draft', () => {
    expect(mine({ isDraft: true })?.since).toBeNull()
  })
})

describe('prProgress before a PR is loaded', () => {
  it('only says what’s certain', () => {
    expect(reviewing({ loaded: false, signals: null, requests: [user('me')] })?.label).toBe('Your review')
    expect(other({ loaded: false, signals: null, isDraft: true })?.label).toBe('Draft')
    expect(other({ loaded: false, signals: null, requests: [user('ben')] })).toBeNull()
  })

  it('goes by the host’s decision and requests when it has them', () => {
    expect(mine({ loaded: false, signals: { reviewDecision: 'approved' } })?.label).toBe('Ready to merge')
    expect(mine({ loaded: false, signals: { reviewDecision: 'approved', checks: failing } })?.label).toBe(
      'Approved · checks failing',
    )
    expect(other({ loaded: false, signals: { reviewDecision: 'approved' } })?.label).toBe('Approved')
    expect(mine({ loaded: false, signals: { reviewDecision: 'changes_requested' } })?.label).toBe('Changes requested')
    expect(mine({ loaded: false, requests: [user('ben')] })?.label).toBe('Waiting for ben')
  })
})

describe('weakestTone', () => {
  it('picks the PR furthest from merging', () => {
    expect(weakestTone(['ready', 'done', 'ready'])).toBe('done')
    expect(weakestTone(['ready', 'draft', 'waiting'])).toBe('draft')
    expect(weakestTone(['waiting', 'action'])).toBe('action')
  })

  it('claims nothing while any PR is unknown, or there are none', () => {
    expect(weakestTone(['ready', null])).toBeNull()
    expect(weakestTone([])).toBeNull()
  })
})
