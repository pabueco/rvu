import type { ConvEvent, PullSnapshot, ReviewRequest } from './types'

export type ReviewerState = 'changes_requested' | 'requested' | 'approved' | 'commented' | 'dismissed'

export const REVIEWER_STATE_LABELS: Record<ReviewerState, string> = {
  changes_requested: 'Changes requested',
  requested: 'Requested',
  approved: 'Approved',
  commented: 'Commented',
  dismissed: 'Dismissed',
}

export interface Reviewer {
  /** A login, or a team's "org/team". */
  name: string
  kind: 'user' | 'team' | 'bot'
  state: ReviewerState
  /** When they last reviewed, or were asked to. */
  at: string | null
  requestedBy?: string
}

/** Every reviewer with their verdict, one per line, for a tooltip. */
export function describeReviewers(people: Reviewer[]): string {
  return people.map(r => `${r.kind === 'team' ? r.name : `@${r.name}`}: ${REVIEWER_STATE_LABELS[r.state]}`).join('\n')
}

/** What a reviewer has said, as far as it counts: anyone asked or dismissed still owes a verdict. */
export type Verdict = 'changes_requested' | 'approved' | 'commented' | 'pending'

const VERDICT_ORDER: Verdict[] = ['changes_requested', 'approved', 'commented', 'pending']

/** Still owe a decision: asked and not answered, only commented, or had their verdict dismissed. */
export const owesVerdict = (r: Reviewer) =>
  r.state === 'requested' || r.state === 'commented' || r.state === 'dismissed'

const verdictOf = (r: Reviewer): Verdict => (r.state === 'requested' || r.state === 'dismissed' ? 'pending' : r.state)

/** Reviewers by verdict, blocking first, keeping their order within each. */
export function verdictGroups(people: Reviewer[]): { verdict: Verdict; people: Reviewer[] }[] {
  return VERDICT_ORDER.map(verdict => ({ verdict, people: people.filter(r => verdictOf(r) === verdict) })).filter(
    group => group.people.length,
  )
}

export interface Reviewers {
  /** Everyone whose verdict counts, blocking first. */
  people: Reviewer[]
  /** Bots that reviewed but aren't counted like people. */
  bots: Reviewer[]
}

const VERDICTS: Record<string, ReviewerState> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  COMMENTED: 'commented',
  DISMISSED: 'dismissed',
}

const ORDER = Object.keys(REVIEWER_STATE_LABELS) as ReviewerState[]

const lower = (s: string) => s.toLowerCase()

/**
 * A comment review with no text. GitHub files one around every inline comment or
 * reply made outside a review, so it says nothing beyond those comments.
 */
export const wrapsInlineCommentsOnly = (e: ConvEvent) =>
  e.kind === 'review' && e.reviewState === 'COMMENTED' && !e.body?.trim()

/**
 * The review requests still open. Submitting a review answers that person's request,
 * but right after, the host can still list it for a while. So a request older than
 * the person's latest review is already answered, while asking again is newer than it.
 * Without a time for the request, it counts as open.
 */
export function openReviewRequests({
  pr,
  events,
  reviewRequestedAt,
}: Pick<PullSnapshot, 'pr' | 'events' | 'reviewRequestedAt'>): ReviewRequest[] {
  const reviewedAt = new Map<string, string>()
  for (const event of events) {
    if (event.kind !== 'review' || !event.actor || !(event.reviewState && VERDICTS[event.reviewState])) continue
    // GitHub leaves the request open after a lone inline comment, so it isn't answered yet.
    if (wrapsInlineCommentsOnly(event)) continue
    const key = lower(event.actor.login)
    const prior = reviewedAt.get(key)
    if (!prior || event.at > prior) reviewedAt.set(key, event.at)
  }

  return pr.reviewRequests.filter(request => {
    if (request.kind !== 'user') return true
    const key = lower(request.login)
    const asked = reviewRequestedAt?.[key]
    const reviewed = reviewedAt.get(key)
    return !asked || !reviewed || asked > reviewed
  })
}

/**
 * Who was asked to review and who did, like the host's own reviewer list. Each one's
 * latest verdict wins, but a comment doesn't take back an approval or a change
 * request. Being asked again makes them pending, whatever they said before. The
 * author is left out, as replying in a code thread files a review of their own.
 */
export function reviewers(
  {
    pr,
    events,
    reviewRequestedAt,
    reviewRequestedBy,
  }: Pick<PullSnapshot, 'pr' | 'events' | 'reviewRequestedAt' | 'reviewRequestedBy'>,
  reviewBots: string[] = [],
): Reviewers {
  const author = pr.author ? lower(pr.author.login) : null
  const counted = new Set(reviewBots.map(lower))
  const byName = new Map<string, Reviewer>()

  const sorted = events.filter(e => e.kind === 'review').sort((a, b) => a.at.localeCompare(b.at))
  for (const event of sorted) {
    const state = event.reviewState && VERDICTS[event.reviewState]
    if (!event.actor || !state) continue
    const key = lower(event.actor.login)
    if (key === author) continue
    const prior = byName.get(key)
    if (state === 'commented' && prior && prior.state !== 'dismissed') continue
    const kind = event.actor.kind === 'bot' && !counted.has(key) ? 'bot' : 'user'
    byName.set(key, { name: event.actor.login, kind, state, at: event.at })
  }

  for (const request of openReviewRequests({ pr, events, reviewRequestedAt })) {
    const name = request.kind === 'user' ? request.login : request.slug
    const key = lower(name)
    byName.set(key, {
      name: byName.get(key)?.name ?? name,
      kind: request.kind,
      state: 'requested',
      at: reviewRequestedAt?.[key] ?? null,
      requestedBy: reviewRequestedBy?.[key],
    })
  }

  const all = [...byName.values()].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))
  return { people: all.filter(r => r.kind !== 'bot'), bots: all.filter(r => r.kind === 'bot') }
}
