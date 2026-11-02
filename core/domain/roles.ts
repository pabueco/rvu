import { mentionsLogin } from './mentions'
import type { PullSnapshot, Viewer } from './types'

export type PrRole = 'mine' | 'reviewing' | 'involved' | 'other'

/** Highest priority first. */
export const ROLE_ORDER: PrRole[] = ['mine', 'reviewing', 'involved', 'other']

export const ROLE_LABELS: Record<PrRole, string> = {
  mine: 'Mine',
  reviewing: 'Reviewing',
  involved: 'Involved',
  other: 'Other open',
}

const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase()

export function isDirectlyRequested(s: PullSnapshot, viewer: Viewer): boolean {
  return s.pr.reviewRequests.some(r => r.kind === 'user' && same(r.login, viewer.login))
}

function isRequestedViaTeam(s: PullSnapshot, viewer: Viewer): boolean {
  return s.pr.reviewRequests.some(r =>
    r.kind === 'team' && viewer.teams.some(t => same(t, r.slug)))
}

/** The first match wins, in the order of the spec's role list. */
export function deriveRole(s: PullSnapshot, viewer: Viewer): PrRole {
  if (same(s.pr.author?.login, viewer.login)) return 'mine'

  const mine = (actor: { login: string } | null) => same(actor?.login, viewer.login)
  const hasReviewed = s.events.some(e => e.kind === 'review' && mine(e.actor))
  if (isDirectlyRequested(s, viewer) || isRequestedViaTeam(s, viewer) || hasReviewed) return 'reviewing'

  const assigned = s.pr.assignees.some(a => same(a, viewer.login))
  const engaged = s.events.some(e =>
    (e.kind === 'comment' && mine(e.actor)) || mentionsLogin(e.body, viewer.login))
  if (assigned || engaged) return 'involved'

  return 'other'
}

/** A stack sits in the highest-priority role of any member. */
export function highestRole(roles: Iterable<PrRole>): PrRole {
  let best = ROLE_ORDER.length - 1
  for (const role of roles) best = Math.min(best, ROLE_ORDER.indexOf(role))
  return ROLE_ORDER[best]!
}
