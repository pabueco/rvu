import { itemOutcome } from '../agents/reports'
import { isOutdated, type CommentContent, type DiffThread } from './diffComments'

/** Why a card starts collapsed: its thread is settled one way or another, or its item is answered. Null for one that starts open. */
export type Settled = 'resolved' | 'done' | 'outdated' | 'agree' | 'dismiss' | null

/** What the viewer chose for a card, and how it was settled when they did. */
export interface FoldChoice {
  collapsed: boolean
  settled: Settled
}

/** New comments, and threads that so far exist only in the pending review, start open. */
export function settledOf(content: CommentContent): Settled {
  switch (content.kind) {
    case 'draft':
      return null
    case 'thread':
      return threadSettled(content.thread)
    case 'agent':
      return itemOutcome(content.placed.item)
  }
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
 * A choice counts while the card is settled as it was when it was made, so resolving,
 * marking done, answering or someone writing again lets the state decide anew. A `held` card, such as
 * one with the viewer's draft in it, never folds by itself.
 */
export function isCollapsed(settled: Settled, choice: FoldChoice | undefined, held: boolean): boolean {
  if (choice?.settled === settled) return choice.collapsed
  return settled !== null && !held
}

/**
 * Drops the choices of cards now settled differently from when they were made, so a thread
 * going back to how it was, such as done and then written in again, follows its state.
 * Cards not in `settled`, such as another PR's, keep theirs. Returns the same map when nothing changed.
 */
export function withoutStaleChoices(
  choices: Map<string, FoldChoice>,
  settled: ReadonlyMap<string, Settled>,
): Map<string, FoldChoice> {
  const isStale = ([key, choice]: [string, FoldChoice]) => settled.has(key) && settled.get(key) !== choice.settled
  const kept = [...choices].filter(entry => !isStale(entry))

  return kept.length === choices.size ? choices : new Map(kept)
}
