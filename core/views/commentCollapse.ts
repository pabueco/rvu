import { isOutdated, type CommentItem, type DiffThread } from './diffComments'

/** Why a card starts collapsed: its thread is settled one way or another. Null for one that starts open. */
export type Settled = 'resolved' | 'done' | 'outdated' | null

/** What the viewer chose for a card, and how its thread was settled when they did. */
export interface FoldChoice {
  collapsed: boolean
  settled: Settled
}

/** New comments, and threads that so far exist only in the pending review, start open. */
export function settledOf(item: CommentItem): Settled {
  return item.kind === 'draft' ? null : threadSettled(item.thread)
}

function threadSettled(thread: DiffThread): Settled {
  if (thread.resolved) return 'resolved'
  if (thread.done) return 'done'
  // Still the viewer's to finish, whatever was pushed since.
  if (thread.view.state === 'pending') return null
  // Outdated on its own PR, not merely without a line in the diff on screen, as a stack's can leave it.
  return isOutdated(thread) ? 'outdated' : null
}

/**
 * A choice counts while the thread is settled as it was when it was made, so resolving,
 * marking done or someone writing again lets the state decide anew. A `held` card, such as
 * one with the viewer's draft in it, never folds by itself.
 */
export function isCollapsed(settled: Settled, choice: FoldChoice | undefined, held: boolean): boolean {
  if (choice?.settled === settled) return choice.collapsed
  return settled !== null && !held
}

/**
 * Drops the choices of threads now settled differently from when they were made, so a thread
 * going back to how it was, such as done and then written in again, follows its state.
 * Returns the same map when nothing changed.
 */
export function withoutStaleChoices(choices: Map<string, FoldChoice>, threads: DiffThread[]): Map<string, FoldChoice> {
  const stale = threads.filter(thread => {
    const choice = choices.get(thread.key)
    return choice && choice.settled !== threadSettled(thread)
  })
  if (!stale.length) return choices
  const kept = new Map(choices)
  for (const thread of stale) kept.delete(thread.key)
  return kept
}
