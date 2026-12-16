import { approvalLabel, approvalStage, DEFAULT_APPROVAL_RULES, type ApprovalStage } from './approval'
import { pendingComments } from './pendingReview'
import { prState } from './prStatus'
import { owesVerdict, reviewers, wrapsInlineCommentsOnly, type Reviewer } from './reviewers'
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
  /** The next move is nobody's until the checks finish. */
  waitingOnChecks?: boolean
  /** The viewer's own PR is approved, even while something still stands in the way of merging. */
  approved?: boolean
  /** When it came to this, as far as the PR says: someone was asked, answered or pushed. */
  since: string | null
}

export interface ProgressContext {
  viewer: Viewer
  role: PrRole
  /** Threads waiting on the viewer's reply. */
  needsYou: number
  /** When the longest of those started waiting. */
  needsYouSince?: string | null
  /** Bots whose reviews count like a person's. */
  reviewBots?: string[]
  /** The author's PR only counts as approved once everyone who reviewed or was asked has approved. */
  requireAllApprovals?: boolean
  /**
   * Names who a PR the viewer only follows is waiting for. A stack shows everyone's
   * PRs together, where "Waiting for review" wouldn't say whose move it is.
   */
  namesWaiting?: boolean
}

type ProgressInput = Pick<PullSnapshot, 'pr' | 'events' | 'detailUpdatedAt' | 'reviewRequestedAt' | 'reviewRequestedBy'>

const lower = (s: string) => s.toLowerCase()

/** A team goes by its own name, without the org. */
const shortName = (r: Reviewer) => (r.kind === 'team' ? r.name.slice(r.name.indexOf('/') + 1) : r.name)
const shortNames = (list: Reviewer[]) => list.map(shortName)

/** "lucy", "lucy, ben", or "3 reviewers" once a list gets long. */
function names(list: Reviewer[]): string {
  return list.length > 2 ? `${list.length} reviewers` : list.map(shortName).join(', ')
}

/**
 * One short phrase for where a PR stands, from the viewer's side: what they have
 * to do, or who they're waiting for. The first matching rule wins. See "Left pane"
 * in docs/SPEC.md.
 */
export function prProgress(s: ProgressInput, ctx: ProgressContext): PrProgress | null {
  const { people } = reviewers(s, ctx.reviewBots)
  const status: Status = (tone, label, since, waitingOn = []) => ({ tone, label, people, waitingOn, since })

  if (prState(s.pr) === 'draft') return status('draft', 'Draft', null)
  if (s.detailUpdatedAt === null) return unloaded(s, ctx, status)
  if (ctx.role === 'mine') return forAuthor(s, people, ctx, status)
  if (ctx.role === 'reviewing') return forReviewer(s, people, ctx, status) ?? overview(s, people, ctx, status)
  return overview(s, people, ctx, status)
}

type Status = (tone: ProgressTone, label: string, since: string | null, waitingOn?: string[]) => PrProgress

/** The first or the last time any of them was asked or answered. */
const earliestAt = (list: Reviewer[]) =>
  list
    .flatMap(r => r.at ?? [])
    .sort()
    .at(0) ?? null
const latestAt = (list: Reviewer[]) =>
  list
    .flatMap(r => r.at ?? [])
    .sort()
    .at(-1) ?? null

/** Someone else's PR with changes requested is its author's move. */
const authorOf = (s: ProgressInput) => (s.pr.author ? [s.pr.author.login] : [])

/** Without reviews loaded, only what the request list and the host's decision say for sure. */
function unloaded(s: ProgressInput, ctx: ProgressContext, status: Status): PrProgress | null {
  const viewer = lower(ctx.viewer.login)
  const direct = s.pr.reviewRequests.some(r => r.kind === 'user' && lower(r.login) === viewer)
  if (ctx.role === 'reviewing' && direct) return status('action', 'Your review', s.reviewRequestedAt?.[viewer] ?? null)

  const decision = s.pr.signals?.reviewDecision
  if (decision === 'changes_requested')
    return status('blocked', 'Changes requested', null, ctx.role === 'mine' ? [] : authorOf(s))
  if (!s.pr.signals) return null
  const { people } = reviewers({ ...s, events: [] }, ctx.reviewBots)
  const stage = ctx.role === 'mine' ? approvalStage(s, people, requiresAll(ctx)) : null
  if (stage) return approvedStatus(stage, null, status)
  if (decision === 'approved') return status('done', 'Approved', null)
  return people.length
    ? status('waiting', `Waiting for ${names(people)}`, earliestAt(people), shortNames(people))
    : null
}

const requiresAll = (ctx: ProgressContext) => ctx.requireAllApprovals ?? DEFAULT_APPROVAL_RULES.requireAllApprovals

/**
 * The author's approved PR is theirs to merge, or to get past what's in the way. While
 * checks run, it waits. A check that won't start or finish on its own needs them to look.
 */
const APPROVED_TONES: Record<ApprovalStage, ProgressTone> = {
  ready: 'ready',
  checks_running: 'waiting',
  checks_waiting: 'action',
  checks_failing: 'action',
  conflicts: 'action',
}

function approvedStatus(stage: ApprovalStage, since: string | null, status: Status): PrProgress {
  const progress = { ...status(APPROVED_TONES[stage], approvalLabel(stage), since), approved: true }
  return stage === 'checks_running' ? { ...progress, waitingOnChecks: true } : progress
}

function forAuthor(s: ProgressInput, people: Reviewer[], ctx: ProgressContext, status: Status): PrProgress {
  const changes = people.filter(r => r.state === 'changes_requested')
  if (changes.length) return status('blocked', `Changes requested by ${names(changes)}`, earliestAt(changes))

  const pending = people.filter(owesVerdict)
  const approvals = people.filter(r => r.state === 'approved')
  const approved = approvals.length

  // Before replies: the PR is the author's to merge, and the card's dot already
  // says if something still needs a reply.
  const stage = approvalStage(s, people, requiresAll(ctx))
  if (stage) return approvedStatus(stage, latestAt(approvals), status)

  if (ctx.needsYou) {
    const commented = people.filter(r => r.state === 'commented')
    return status(
      'action',
      commented.length ? `Feedback from ${names(commented)}` : 'New feedback',
      ctx.needsYouSince ?? null,
    )
  }

  if (!people.length) return status('action', 'No reviewers yet', s.pr.createdAt)
  if (pending.length) {
    const count = approved ? ` · ${approved}/${people.length} approved` : ''
    return status('waiting', `Waiting for ${names(pending)}${count}`, earliestAt(pending), shortNames(pending))
  }
  return status('action', 'Needs another approval', latestAt(approvals))
}

function forReviewer(s: ProgressInput, people: Reviewer[], ctx: ProgressContext, status: Status): PrProgress | null {
  // Nobody else can see these, so only a reminder here keeps them from going stale.
  const unsent = pendingComments(s).length
  if (unsent) return status('action', `${unsent} pending, not submitted`, null)

  const viewer = lower(ctx.viewer.login)
  const author = s.pr.author?.login ?? null
  const myReviews = s.events
    .filter(e => e.kind === 'review' && e.actor && lower(e.actor.login) === viewer)
    .sort((a, b) => a.at.localeCompare(b.at))
  // Lone inline comments leave a request open, so they don't make this a second look.
  const reviewedBefore = myReviews.some(e => !wrapsInlineCommentsOnly(e))
  const me = people.find(r => r.kind === 'user' && lower(r.name) === viewer)

  const viaTeam = isRequestedViaTeam(s, ctx.viewer) && !reviewedBefore
  if (me?.state === 'requested' || viaTeam) {
    const asked = me?.at ?? earliestAt(people.filter(r => r.kind === 'team' && r.state === 'requested'))
    return status('action', reviewedBefore ? 'Re-review requested' : 'Your review', asked)
  }

  if (ctx.needsYou) return status('action', author ? `${author} replied` : 'New replies', ctx.needsYouSince ?? null)
  if (!me) return null

  if (me.state === 'approved') {
    const others = people.filter(owesVerdict)
    return status(
      'done',
      others.length ? `You approved · waiting for ${names(others)}` : 'Approved',
      me.at,
      shortNames(others),
    )
  }

  // The author's move, until they reply or ask again: a push alone doesn't ask for anything.
  const lastReview = myReviews.at(-1)?.at ?? null
  // A dismissed verdict is still owed, so there a push is enough.
  const pushed = me.state === 'dismissed' ? latestPushTime(s) : null
  if (lastReview && pushed && pushed > lastReview) return status('action', 'Updated since your review', pushed)
  return status(
    'waiting',
    author ? `Waiting for ${author}` : 'Waiting for the author',
    lastReview,
    author ? [author] : [],
  )
}

/** For a PR the viewer only follows: plain facts, never their move. */
function overview(s: ProgressInput, people: Reviewer[], ctx: ProgressContext, status: Status): PrProgress | null {
  const changes = people.filter(r => r.state === 'changes_requested')
  if (changes.length)
    return status('blocked', `Changes requested by ${names(changes)}`, earliestAt(changes), authorOf(s))

  const pending = people.filter(owesVerdict)
  const approvals = people.filter(r => r.state === 'approved')
  const approved = approvals.length
  if (approved && pending.length)
    return status('done', `${approved}/${people.length} approved`, earliestAt(pending), shortNames(pending))
  if (approved || s.pr.signals?.reviewDecision === 'approved') return status('done', 'Approved', latestAt(approvals))
  if (pending.length) {
    return status(
      'waiting',
      ctx.namesWaiting ? `Waiting for ${names(pending)}` : 'Waiting for review',
      earliestAt(pending),
      shortNames(pending),
    )
  }
  // Asking for reviews is the author's move, which is worth saying where everyone's PRs are together.
  return ctx.namesWaiting ? status('waiting', 'No reviewers yet', s.pr.createdAt, authorOf(s)) : null
}
