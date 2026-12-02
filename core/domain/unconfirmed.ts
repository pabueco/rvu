import type { PrStateChange } from './prStatus'
import type { Label, PullSnapshot, ReactionContent, ReviewRequest, ThreadRecord } from './types'

/** A write that GitHub hasn't confirmed yet, as a change to lay over its copy of the PR. */
export interface UnconfirmedChange {
  id: string
  prKey: string
  apply: (snapshot: PullSnapshot) => PullSnapshot
}

/** Changes are applied in the order given, so pass them oldest first. */
export function applyUnconfirmed(snapshot: PullSnapshot, changes: readonly UnconfirmedChange[]): PullSnapshot {
  return changes
    .filter(change => change.prKey === snapshot.pr.key)
    .reduce((current, change) => change.apply(current), snapshot)
}

export function withResolved(s: PullSnapshot, threadKey: string, resolved: boolean): PullSnapshot {
  return {
    ...s,
    threads: s.threads.map(thread => (thread.key === threadKey ? { ...thread, isResolved: resolved } : thread)),
  }
}

export function withReaction(s: PullSnapshot, eventId: string, content: ReactionContent, on: boolean): PullSnapshot {
  return {
    ...s,
    events: s.events.map(event => {
      if (event.id !== eventId) return event

      const existing = event.reactions ?? []
      const current = existing.find(reaction => reaction.content === content)
      const reactedByOthers = (current?.count ?? 0) - (current?.viewerReacted ? 1 : 0)
      const count = reactedByOthers + (on ? 1 : 0)
      const mine = { content, count, viewerReacted: on }

      // Kept in its place, so toggling doesn't make the chip jump to the end and back.
      const reactions = !current
        ? [...existing, ...(count > 0 ? [mine] : [])]
        : count > 0
          ? existing.map(reaction => (reaction === current ? mine : reaction))
          : existing.filter(reaction => reaction !== current)

      return { ...event, reactions }
    }),
  }
}

export function withLabels(s: PullSnapshot, added: readonly Label[], removedIds: readonly string[]): PullSnapshot {
  const kept = s.pr.labels.filter(label => !removedIds.includes(label.id) && !added.some(a => a.id === label.id))
  const labels = [...kept, ...added].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  return { ...s, pr: { ...s.pr, labels } }
}

export function withReviewRequests(
  s: PullSnapshot,
  change: { added: readonly string[]; removed: readonly string[]; by: string; at: string },
): PullSnapshot {
  const added = change.added.map(login => login.toLowerCase())
  const removed = change.removed.map(login => login.toLowerCase())
  const touched = new Set([...added, ...removed])

  const untouched = s.pr.reviewRequests.filter(
    request => request.kind === 'team' || !touched.has(request.login.toLowerCase()),
  )
  const asked = change.added.map((login): ReviewRequest => ({ kind: 'user', login }))

  const reviewRequestedAt = { ...s.reviewRequestedAt }
  const reviewRequestedBy = { ...s.reviewRequestedBy }
  for (const login of added) {
    reviewRequestedAt[login] = change.at
    reviewRequestedBy[login] = change.by
  }

  return { ...s, pr: { ...s.pr, reviewRequests: [...untouched, ...asked] }, reviewRequestedAt, reviewRequestedBy }
}

export function withTitle(s: PullSnapshot, title: string): PullSnapshot {
  return { ...s, pr: { ...s.pr, title } }
}

export function withPrState(s: PullSnapshot, changes: readonly PrStateChange[]): PullSnapshot {
  const pr = changes.reduce((current, change) => {
    switch (change) {
      case 'close':
        return { ...current, status: 'closed' as const }
      case 'reopen':
        return { ...current, status: 'open' as const }
      case 'ready':
        return { ...current, isDraft: false }
      case 'draft':
        return { ...current, isDraft: true }
    }
  }, s.pr)

  return { ...s, pr }
}

/** A code thread that existed only through its pending comments goes with them. */
export function withoutPendingReview(s: PullSnapshot): PullSnapshot {
  const events = s.events.filter(event => !event.pending)
  const pendingKeys = new Set(s.events.filter(event => event.pending).map(event => event.threadKey))
  const isEmptied = (thread: ThreadRecord) =>
    thread.kind === 'code' && pendingKeys.has(thread.key) && !events.some(event => event.threadKey === thread.key)

  return { ...s, pendingReview: null, events, threads: s.threads.filter(thread => !isEmptied(thread)) }
}

/** A code thread has no reason to stay once its last comment is gone. The main thread always stays. */
export function withoutMessage(s: PullSnapshot, eventId: string): PullSnapshot {
  const removed = s.events.find(event => event.id === eventId)
  if (!removed) return s

  const events = s.events.filter(event => event.id !== eventId)
  const emptied = removed.threadKey !== undefined && !events.some(event => event.threadKey === removed.threadKey)
  const threads = s.threads.filter(thread => !(emptied && thread.key === removed.threadKey && thread.kind === 'code'))

  return { ...s, events, threads }
}

export function withEditedMessage(
  s: PullSnapshot,
  edit: { eventId: string; body: string; bodyHtml: string; at: string },
): PullSnapshot {
  if (!s.events.some(event => event.id === edit.eventId)) return s

  return {
    ...s,
    events: s.events.map(event =>
      event.id === edit.eventId ? { ...event, body: edit.body, bodyHtml: edit.bodyHtml, editedAt: edit.at } : event,
    ),
  }
}
