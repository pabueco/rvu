import { prState } from './prStatus'
import { reviewers, type Reviewer } from './reviewers'
import { isRequestedViaTeam, type PrRole } from './roles'
import { latestPushTime } from './threadState'
import type { PullSnapshot, Viewer } from './types'

/**
 * Whose move it is, which sets how a status looks. `ready` is the author's own
 * PR with nothing left in the way, which is their move too, but a happy one.
 */
export type ProgressTone = 'action' | 'ready' | 'waiting' | 'blocked' | 'done' | 'draft'

/** From furthest from merging to closest, for summing up a stack by its weakest PR. */
const TONE_ORDER: ProgressTone[] = ['draft', 'blocked', 'action', 'waiting', 'done', 'ready']

/**
 * The tone of the least-advanced PR. Null while any PR's status isn't known, as
 * that one could be anywhere.
 */
export function weakestTone(tones: (ProgressTone | null)[]): ProgressTone | null {
  if (!tones.length || tones.includes(null)) return null
  return TONE_ORDER.find(tone => tones.includes(tone)) ?? null
}

export interface PrProgress {
  tone: ProgressTone
  label: string
  /** Everyone whose verdict counts, for a tooltip. */
  people: Reviewer[]
  /** Who has the next move when it isn't the viewer, by the names the label uses. */
  waitingOn: string[]
}

export interface ProgressContext {
  viewer: Viewer
  role: PrRole
  /** Threads waiting on the viewer's reply. */
  needsYou: number
  /** Bots whose reviews count like a person's. */
  reviewBots?: string[]
  /**
   * Names who a PR the viewer only follows is waiting for. A stack shows everyone's
   * PRs together, where "Waiting for review" wouldn't say whose move it is.
   */
  namesWaiting?: boolean
}

type ProgressInput = Pick<PullSnapshot, 'pr' | 'events' | 'detailUpdatedAt' | 'reviewRequestedAt' | 'reviewRequestedBy' | 'pendingReview'>

const lower = (s: string) => s.toLowerCase()

/** A team goes by its own name, without the org. */
const shortName = (r: Reviewer) => r.kind === 'team' ? r.name.slice(r.name.indexOf('/') + 1) : r.name
const shortNames = (list: Reviewer[]) => list.map(shortName)

/** "lucy", "lucy, ben", or "3 reviewers" once a list gets long. */
export function names(list: Reviewer[]): string {
  return list.length > 2 ? `${list.length} reviewers` : list.map(shortName).join(', ')
}

/** Still owe a decision: asked and not answered, only commented, or had their verdict dismissed. */
const isPending = (r: Reviewer) => r.state === 'requested' || r.state === 'commented' || r.state === 'dismissed'

/**
 * One short phrase for where a PR stands, from the viewer's side: what they have
 * to do, or who they're waiting for. The first matching rule wins. See "Left pane"
 * in docs/SPEC.md.
 */
export function prProgress(s: ProgressInput, ctx: ProgressContext): PrProgress | null {
  const { people } = reviewers(s, ctx.reviewBots)
  const status: Status = (tone, label, waitingOn = []) => ({ tone, label, people, waitingOn })

  if (prState(s.pr) === 'draft') return status('draft', 'Draft')
  if (s.detailUpdatedAt === null) return unloaded(s, ctx, status)
  if (ctx.role === 'mine') return forAuthor(s, people, ctx, status)
  if (ctx.role === 'reviewing') return forReviewer(s, people, ctx, status) ?? overview(s, people, ctx, status)
  return overview(s, people, ctx, status)
}

type Status = (tone: ProgressTone, label: string, waitingOn?: string[]) => PrProgress

/** Someone else's PR with changes requested is its author's move. */
const authorOf = (s: ProgressInput) => s.pr.author ? [s.pr.author.login] : []

/** Without reviews loaded, only what the request list and the host's decision say for sure. */
function unloaded(s: ProgressInput, ctx: ProgressContext, status: Status): PrProgress | null {
  const viewer = lower(ctx.viewer.login)
  const direct = s.pr.reviewRequests.some(r => r.kind === 'user' && lower(r.login) === viewer)
  if (ctx.role === 'reviewing' && direct) return status('action', 'Your review')

  const decision = s.pr.signals?.reviewDecision
  if (decision === 'changes_requested') return status('blocked', 'Changes requested', ctx.role === 'mine' ? [] : authorOf(s))
  if (decision === 'approved') return status('done', 'Approved')
  if (!s.pr.signals) return null
  const { people } = reviewers({ ...s, events: [] }, ctx.reviewBots)
  return people.length ? status('waiting', `Waiting for ${names(people)}`, shortNames(people)) : null
}

function forAuthor(s: ProgressInput, people: Reviewer[], ctx: ProgressContext, status: Status): PrProgress {
  const changes = people.filter(r => r.state === 'changes_requested')
  if (changes.length) return status('blocked', `Changes requested by ${names(changes)}`)

  const decision = s.pr.signals?.reviewDecision ?? null
  const pending = people.filter(isPending)
  const approved = people.filter(r => r.state === 'approved').length

  // Before replies: a thanks in an approval is worth answering, but the PR is still
  // ready, and the card's dot already says something needs a reply.
  if (!pending.length && (decision === 'approved' || (decision === null && approved))) {
    const checks = s.pr.signals?.checks?.state
    const clear = (!checks || checks === 'success') && s.pr.signals?.mergeable !== 'conflicting'
    return clear ? status('ready', 'Ready to merge') : status('done', 'Approved')
  }

  if (ctx.needsYou) {
    const commented = people.filter(r => r.state === 'commented')
    return status('action', commented.length ? `Feedback from ${names(commented)}` : 'New feedback')
  }

  if (!people.length) return status('action', 'No reviewers yet')
  if (pending.length) {
    const count = approved ? ` · ${approved}/${people.length} approved` : ''
    return status('waiting', `Waiting for ${names(pending)}${count}`, shortNames(pending))
  }
  return status('action', 'Needs another approval')
}

function forReviewer(s: ProgressInput, people: Reviewer[], ctx: ProgressContext, status: Status): PrProgress | null {
  // Nobody else can see these, so only a reminder here keeps them from going stale.
  const unsent = s.pendingReview?.comments.length ?? 0
  if (unsent) return status('action', `${unsent} pending, not submitted`)

  const viewer = lower(ctx.viewer.login)
  const author = s.pr.author?.login ?? null
  const myReviews = s.events
    .filter(e => e.kind === 'review' && e.actor && lower(e.actor.login) === viewer)
    .sort((a, b) => a.at.localeCompare(b.at))
  const me = people.find(r => r.kind === 'user' && lower(r.name) === viewer)

  const viaTeam = isRequestedViaTeam(s, ctx.viewer) && !myReviews.length
  if (me?.state === 'requested' || viaTeam) {
    return status('action', myReviews.length ? 'Re-review requested' : 'Your review')
  }

  if (ctx.needsYou) return status('action', author ? `${author} replied` : 'New replies')
  if (!me) return null

  if (me.state === 'approved') {
    const others = people.filter(isPending)
    return status('done', others.length ? `You approved · waiting for ${names(others)}` : 'Approved', shortNames(others))
  }

  // Changes requested, a comment, or a dismissed approval: the author's move, until they push.
  const lastReview = myReviews.at(-1)?.at ?? null
  const pushed = latestPushTime(s)
  if (lastReview && pushed && pushed > lastReview) return status('action', 'Updated since your review')
  return status('waiting', author ? `Waiting for ${author}` : 'Waiting for the author', author ? [author] : [])
}

/** For a PR the viewer only follows: plain facts, never their move. */
function overview(s: ProgressInput, people: Reviewer[], ctx: ProgressContext, status: Status): PrProgress | null {
  const changes = people.filter(r => r.state === 'changes_requested')
  if (changes.length) return status('blocked', `Changes requested by ${names(changes)}`, authorOf(s))

  const pending = people.filter(isPending)
  const approved = people.filter(r => r.state === 'approved').length
  if (approved && pending.length) return status('done', `${approved}/${people.length} approved`, shortNames(pending))
  if (approved || s.pr.signals?.reviewDecision === 'approved') return status('done', 'Approved')
  if (pending.length) {
    return status('waiting', ctx.namesWaiting ? `Waiting for ${names(pending)}` : 'Waiting for review', shortNames(pending))
  }
  // Asking for reviews is the author's move, which is worth saying where everyone's PRs are together.
  return ctx.namesWaiting ? status('waiting', 'No reviewers yet', authorOf(s)) : null
}
