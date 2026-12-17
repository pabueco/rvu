import { mentionsLogin } from './mentions'
import { pendingComments } from './pendingReview'
import { openReviewRequests, wrapsInlineCommentsOnly } from './reviewers'
import { sameLogin } from './threadState'
import type { PullRequest, PullSnapshot, Viewer } from './types'

export type PrRole = 'mine' | 'reviewing' | 'involved' | 'other'

/** Highest priority first. */
export const ROLE_ORDER: PrRole[] = ['mine', 'reviewing', 'involved', 'other']

export const ROLE_LABELS: Record<PrRole, string> = {
  mine: 'Mine',
  reviewing: 'Reviewing',
  involved: 'Involved',
  other: 'Other open',
}

export const isAuthor = (pr: Pick<PullRequest, 'author'>, viewer: Pick<Viewer, 'login'>) =>
  sameLogin(pr.author?.login, viewer.login)

/** The host doesn't let anyone review their own PR, nor a closed one. */
export const canReview = (pr: Pick<PullRequest, 'author' | 'status'>, viewer: Pick<Viewer, 'login'> | null) =>
  pr.status === 'open' && viewer !== null && !isAuthor(pr, viewer)

export function isDirectlyRequested(
  s: Pick<PullSnapshot, 'pr' | 'events' | 'reviewRequestedAt'>,
  viewer: Viewer,
): boolean {
  return openReviewRequests(s).some(r => r.kind === 'user' && sameLogin(r.login, viewer.login))
}

export interface DirectRequest {
  at: string
  by: string | null
  /** The viewer reviewed before, so this asks them to look again. */
  again: boolean
}

/** The viewer's open review request, if they were asked directly. */
export function directRequest(
  s: Pick<PullSnapshot, 'pr' | 'events' | 'reviewRequestedAt' | 'reviewRequestedBy'>,
  viewer: Viewer,
): DirectRequest | null {
  if (!isDirectlyRequested(s, viewer)) return null
  const key = viewer.login.toLowerCase()
  return {
    // Until the details arrive, the PR's own age is the best guess.
    at: s.reviewRequestedAt?.[key] ?? s.pr.createdAt,
    by: s.reviewRequestedBy?.[key] ?? null,
    again: s.events.some(
      e => e.kind === 'review' && !wrapsInlineCommentsOnly(e) && sameLogin(e.actor?.login, viewer.login),
    ),
  }
}

export function isRequestedViaTeam(s: Pick<PullSnapshot, 'pr'>, viewer: Viewer): boolean {
  return s.pr.reviewRequests.some(
    r => r.kind === 'team' && viewer.teams.some(t => t.toLowerCase() === r.slug.toLowerCase()),
  )
}

/** The first match wins, in the order of the spec's role list. */
export function deriveRole(s: PullSnapshot, viewer: Viewer): PrRole {
  if (isAuthor(s.pr, viewer)) return 'mine'

  const mine = (actor: { login: string } | null) => sameLogin(actor?.login, viewer.login)
  const hasReviewed = s.events.some(e => e.kind === 'review' && mine(e.actor)) || pendingComments(s).length > 0
  if (isDirectlyRequested(s, viewer) || isRequestedViaTeam(s, viewer) || hasReviewed) return 'reviewing'

  const assigned = s.pr.assignees.some(a => sameLogin(a, viewer.login))
  const engaged = s.events.some(e => (e.kind === 'comment' && mine(e.actor)) || mentionsLogin(e.body, viewer.login))
  if (assigned || engaged) return 'involved'

  return 'other'
}
