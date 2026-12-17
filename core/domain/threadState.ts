import type { MergeStage, MergeTurn } from './approval'
import { mentionsLogin } from './mentions'
import { wrapsInlineCommentsOnly } from './reviewers'
import type { DirectRequest } from './roles'
import type { Actor, ConvEvent, PullSnapshot, ThreadRecord, Viewer } from './types'

export type ThreadState = 'needs_you' | 'pending' | 'waiting' | 'addressed' | 'done' | 'resolved' | 'quiet'

export const STATE_LABELS: Record<ThreadState, string> = {
  needs_you: 'Needs you',
  pending: 'Pending',
  waiting: 'Waiting',
  addressed: 'Addressed?',
  done: 'Done for you',
  resolved: 'Resolved',
  quiet: 'Quiet',
}

/** The order sections appear in a PR's thread list. */
export const STATE_ORDER: ThreadState[] = ['needs_you', 'pending', 'waiting', 'addressed', 'quiet', 'done', 'resolved']

export interface StateOverride {
  state: ThreadState
  /** When the user set it. Any newer message makes it stale. */
  at: string
}

export interface StatePolicy {
  /** Logins never treated as messages, on top of the bot rules. */
  ignoredLogins: string[]
  /** Bots whose main conversation comments and review summaries count like a person's. */
  countedBots: string[]
  /** Comment bodies that are tool output, whoever's account posted them. */
  automatedBodies: RegExp[]
}

/**
 * Comments that tools post under a person's own account, so the author being a
 * user says nothing. Checked when deriving, so changing this list needs no
 * refetch. Graphite's stack comment comes in two forms.
 */
const GRAPHITE_BODIES: RegExp[] = [
  /utm_source=stack-comment/,
  /not mergeable via GitHub because a downstack PR is open/,
]

/** Its stack comments say a repo uses Graphite, even without a local checkout. */
export function hasGraphiteComment({ events }: Pick<PullSnapshot, 'events'>): boolean {
  return events.some(e => e.kind === 'comment' && GRAPHITE_BODIES.some(body => body.test(e.body ?? '')))
}

export const DEFAULT_POLICY: StatePolicy = { ignoredLogins: [], countedBots: [], automatedBodies: GRAPHITE_BODIES }

/** Why the author's approved PR is theirs to act on. */
const MERGE_REASONS: Record<MergeStage, string> = {
  ready: 'Approved and checks pass, so it’s ready to merge.',
  checks_failing: 'Approved, but checks are failing.',
  checks_waiting: 'Approved, but checks are waiting for a status or an approval.',
  conflicts: 'Approved, but it has conflicts to resolve.',
}

export const OVERRIDE_REASON = 'You marked this done here, not on GitHub. A new message brings it back.'

export interface StateContext {
  viewer: Viewer
  override?: StateOverride | null
  /** A reply this app posted for the thread, where GitHub can't link them. */
  sentReplyAt?: string | null
  /** The viewer's open review request. Reviews are written in the main thread, so it's that thread's turn. */
  reviewRequest?: Pick<DirectRequest, 'at' | 'by'> | null
  /** The viewer's own PR is approved, so an approval's text needs no reply. */
  approved?: boolean
  /** Merging the viewer's approved PR, or clearing its way, is their move, which the main thread carries. */
  mergeTurn?: Pick<MergeTurn, 'stage' | 'at'> | null
  policy?: StatePolicy
}

export interface DerivedState {
  state: ThreadState
  /** One sentence, shown in the "why is this here?" affordance. */
  reason: string
  /** The message a reply would answer. Sets the thread's place in the inbox. */
  awaitingSince: string | null
}

export const sameLogin = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase()

/** Everyone who wrote on these PRs, once each and by login, for picking logins in Settings. */
export function seenActors(snapshots: Iterable<Pick<PullSnapshot, 'events'>>): Actor[] {
  const byLogin = new Map<string, Actor>()
  for (const { events } of snapshots) {
    for (const { actor } of events) {
      if (actor) byLogin.set(actor.login.toLowerCase(), actor)
    }
  }
  return [...byLogin.values()].sort((a, b) => a.login.localeCompare(b.login))
}

/**
 * Whether an event counts as someone speaking in a thread. Pushes, hidden
 * comments and the viewer's pending ones, which nobody else has seen, don't.
 * Bots count on code threads, where they review the code, but not in the main
 * conversation or review summaries, where they post CI noise, unless the
 * viewer listed them.
 */
export function isMessage(event: ConvEvent, thread: ThreadRecord, policy: StatePolicy = DEFAULT_POLICY): boolean {
  if (event.kind === 'push' || event.kind === 'force_push') return false
  if (event.minimized || event.pending) return false
  if (event.kind === 'comment' && policy.automatedBodies.some(re => re.test(event.body ?? ''))) return false
  if (event.actor && policy.ignoredLogins.some(l => sameLogin(l, event.actor!.login))) return false
  if (event.actor?.kind === 'bot' && thread.kind !== 'code') {
    return policy.countedBots.some(l => sameLogin(l, event.actor!.login))
  }
  return true
}

/** Oldest first. Events on the same thread, messages only. */
export function threadMessages(s: PullSnapshot, thread: ThreadRecord, policy?: StatePolicy): ConvEvent[] {
  return s.events
    .filter(e => e.threadKey === thread.key && isMessage(e, thread, policy))
    .sort((a, b) => a.at.localeCompare(b.at))
}

/** What came after a message in its thread. */
export function messagesAfter(
  message: ConvEvent,
  s: PullSnapshot,
  thread: ThreadRecord,
  policy?: StatePolicy,
): ConvEvent[] {
  return threadMessages(s, thread, policy).filter(other => Date.parse(other.at) > Date.parse(message.at))
}

/**
 * Whether the reviewer's standing verdict is an approval given after this review.
 * Comment reviews say nothing about that, and a verdict can be taken back by a
 * later request for changes, or by the approval being dismissed.
 */
function approvedSince(s: PullSnapshot, review: ConvEvent): boolean {
  const verdict = s.events
    .filter(
      e => e.kind === 'review' && e.reviewState !== 'COMMENTED' && sameLogin(e.actor?.login, review.actor?.login ?? ''),
    )
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1)
  return verdict?.reviewState === 'APPROVED' && verdict.at > review.at
}

export function latestPushTime(s: Pick<PullSnapshot, 'events'>): string | null {
  let latest: string | null = null
  for (const e of s.events) {
    if ((e.kind === 'push' || e.kind === 'force_push') && (latest === null || e.at > latest)) latest = e.at
  }
  return latest
}

/**
 * Who has to act next on a thread. The first matching rule wins. See "State
 * derivation" in docs/ARCHITECTURE.md.
 */
export function deriveState(s: PullSnapshot, thread: ThreadRecord, ctx: StateContext): DerivedState {
  const { viewer, override, sentReplyAt, policy } = ctx
  const isViewer = (e: ConvEvent) => sameLogin(e.actor?.login, viewer.login)
  // A lone inline comment files a review too, but it only speaks in its own code thread.
  const isViewerReview = (e: ConvEvent) => e.kind === 'review' && isViewer(e) && !wrapsInlineCommentsOnly(e)
  const reviewRequest = thread.kind === 'main' ? (ctx.reviewRequest ?? null) : null
  const mergeTurn = thread.kind === 'main' ? (ctx.mergeTurn ?? null) : null

  const messages = threadMessages(s, thread, policy)
  // A PR description isn't the author taking a turn in the conversation.
  const spoken = messages.filter(m => m.kind !== 'description' || !isViewer(m))
  const latest = spoken.at(-1) ?? null
  const latestAt = latest?.at ?? null
  // Being asked to review again is news too, so it brings back a thread marked done. So is a newer approval.
  const activityAt = latestOf(
    [reviewRequest, mergeTurn].flatMap(news => (news ? [news.at] : [])),
    latestAt,
  )

  // Done only speaks for this machine, so it gives way to GitHub actually resolving.
  const yieldsToGitHub = override?.state === 'done' && thread.isResolved
  if (override && !yieldsToGitHub && (activityAt === null || activityAt <= override.at)) {
    return {
      state: override.state,
      reason: OVERRIDE_REASON,
      awaitingSince: null,
    }
  }

  if (thread.isResolved) {
    return { state: 'resolved', reason: 'Resolved on GitHub.', awaitingSince: null }
  }

  if (thread.kind === 'review_summary' && latest) {
    if (latest.reviewState === 'DISMISSED') {
      return { state: 'quiet', reason: 'This review was dismissed.', awaitingSince: null }
    }

    if (approvedSince(s, latest)) {
      const who = isViewer(latest) ? 'You' : `@${latest.actor?.login ?? 'someone'}`
      return { state: 'quiet', reason: `${who} approved after this, which settles it.`, awaitingSince: null }
    }

    if (latest.reviewState === 'APPROVED') {
      // Approving ends the viewer's part. Nobody owes them a reply to that.
      if (isViewer(latest)) {
        return { state: 'quiet', reason: 'You approved, so nothing is expected here.', awaitingSince: null }
      }

      // Merging is what's next, and the main thread says so. One item per PR is enough.
      if (ctx.approved) {
        return { state: 'quiet', reason: 'Your PR is approved, so this needs no reply.', awaitingSince: null }
      }

      if (!latest.body?.trim()) {
        return {
          state: 'quiet',
          reason: `@${latest.actor?.login ?? 'someone'} approved without a comment, so there’s nothing to answer.`,
          awaitingSince: null,
        }
      }
    }

    if (isViewer(latest)) {
      // GitHub has no replies to a review, so what follows the viewer's own review is
      // their next review, or the author asking for one.
      if (s.events.some(e => isViewerReview(e) && e.at > latest.at)) {
        return {
          state: 'quiet',
          reason: 'You reviewed again after this, which takes over from it.',
          awaitingSince: null,
        }
      }

      const viewerKey = viewer.login.toLowerCase()
      const askedAgainAt = s.reviewRequestedAt?.[viewerKey]
      if (askedAgainAt && askedAgainAt > latest.at) {
        const by = s.reviewRequestedBy?.[viewerKey]
        return { state: 'addressed', reason: `@${by ?? 'someone'} asked for your review again.`, awaitingSince: null }
      }
    }
  }

  const isAuthor = sameLogin(s.pr.author?.login, viewer.login)
  const participated = messages.some(m => isViewer(m) && m.kind !== 'description')
  const mentioned = messages.some(m => mentionsLogin(m.body, viewer.login))
  const outsider = !isAuthor && !participated && !mentioned && !sentReplyAt && !reviewRequest

  // Answers to a review can only go in the main thread, so reviewing joins it, for what's said after.
  const reviewed = thread.kind === 'main' && s.events.some(e => isViewerReview(e) && !e.pending)
  if (outsider && !reviewed) {
    return { state: 'quiet', reason: 'You aren’t the author, a participant or mentioned here.', awaitingSince: null }
  }

  // A review summary has no reply on GitHub, and the main conversation has no
  // link to reviews, so these count as the viewer's turn in those threads. So does
  // the author asking the reviewer to look again.
  const mainKey = `${s.pr.key}:main`
  const mainThread = s.threads.find(t => t.key === mainKey)
  const answersElsewhere =
    thread.kind === 'code'
      ? []
      : s.events
          .filter(e => {
            if (isViewerReview(e)) return true
            if (!isViewer(e)) return false
            return (
              thread.kind === 'review_summary' &&
              e.threadKey === mainKey &&
              e.kind === 'comment' &&
              isMessage(e, mainThread ?? thread, policy)
            )
          })
          .map(e => e.at)

  const reviewer = thread.kind === 'review_summary' ? latest?.actor?.login.toLowerCase() : undefined
  const askedReviewerAgainAt =
    reviewer && sameLogin(s.reviewRequestedBy?.[reviewer], viewer.login)
      ? (s.reviewRequestedAt?.[reviewer] ?? null)
      : null
  if (askedReviewerAgainAt) answersElsewhere.push(askedReviewerAgainAt)

  const lastMineAt = latestOf([...spoken.filter(isViewer).map(m => m.at), ...answersElsewhere], sentReplyAt ?? null)
  const others = spoken.filter(m => !isViewer(m))
  // Only messages since the viewer's last one are waiting on an answer.
  const unanswered = others.filter(m => lastMineAt === null || m.at > lastMineAt)
  const firstUnanswered = unanswered[0] ?? null
  const lastOther = others.at(-1) ?? null

  // Open until the PR merges, whoever wrote last.
  if (mergeTurn) {
    return {
      state: 'needs_you',
      reason: MERGE_REASONS[mergeTurn.stage],
      awaitingSince: firstUnanswered && firstUnanswered.at < mergeTurn.at ? firstUnanswered.at : mergeTurn.at,
    }
  }

  // Open until the viewer reviews, whoever wrote last.
  if (reviewRequest) {
    return {
      state: 'needs_you',
      reason: reviewRequest.by ? `@${reviewRequest.by} requested your review.` : 'Your review was requested.',
      awaitingSince: firstUnanswered && firstUnanswered.at < reviewRequest.at ? firstUnanswered.at : reviewRequest.at,
    }
  }

  if (thread.isOutdated) {
    const pushedAt = latestPushTime(s)
    const conversationMovedOn = latestAt !== null && (pushedAt === null || latestAt > pushedAt)
    if (!conversationMovedOn) {
      return {
        state: 'addressed',
        reason: 'The code under this thread changed and nobody has written since.',
        awaitingSince: null,
      }
    }
    if (firstUnanswered) {
      return {
        state: 'needs_you',
        reason: `@${lastOther!.actor?.login ?? 'someone'} wrote after the latest push.`,
        awaitingSince: firstUnanswered.at,
      }
    }
    return { state: 'waiting', reason: 'You wrote after the latest push.', awaitingSince: null }
  }

  if (firstUnanswered) {
    const who = `@${lastOther!.actor?.login ?? 'someone'}`
    const why = isAuthor ? 'on your PR' : participated ? 'in a thread you’re part of' : 'and mentioned you'
    return {
      state: 'needs_you',
      reason: outsider
        ? `${who} wrote after your review.`
        : lastMineAt === null
          ? `${who} wrote ${why}.`
          : `${who} wrote after your last message.`,
      awaitingSince: firstUnanswered.at,
    }
  }

  // Reviewing only joins the main thread for what's said after it, so it isn't waiting on anyone.
  if (outsider) {
    return { state: 'quiet', reason: 'Nobody has written here since your review.', awaitingSince: null }
  }

  // An approval is the reviewer's last word, so once it's answered nobody owes anything.
  if (thread.kind === 'review_summary' && latest?.reviewState === 'APPROVED' && !isViewer(latest)) {
    return {
      state: 'quiet',
      reason: `@${latest.actor?.login ?? 'someone'} approved and you answered, so nothing more is expected.`,
      awaitingSince: null,
    }
  }

  // Needs something said here: a bot's summary doesn't count as a message, so
  // there would be nothing for the viewer's later comment to have answered.
  if (lastMineAt !== null && (spoken.length > 0 || sentReplyAt)) {
    return {
      state: 'waiting',
      reason:
        latest && isViewer(latest)
          ? 'You wrote last.'
          : lastMineAt === askedReviewerAgainAt
            ? 'You asked for their review again.'
            : 'You replied after this.',
      awaitingSince: null,
    }
  }

  return { state: 'quiet', reason: 'Nobody has written here yet.', awaitingSince: null }
}

function latestOf(times: string[], extra: string | null): string | null {
  let latest = extra
  for (const t of times) {
    if (latest === null || t > latest) latest = t
  }
  return latest
}
