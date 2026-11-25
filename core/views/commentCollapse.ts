import type { CommentItem } from './diffComments'

/** Why a card starts collapsed: its thread is settled one way or another. Null for one that starts open. */
export type Settled = 'resolved' | 'done' | 'outdated' | null

/** What the viewer chose for a card, and how its thread was settled when they did. */
export interface FoldChoice {
  collapsed: boolean
  settled: Settled
}

/** New comments, and threads that so far exist only in the pending review, start open. */
export function settledOf(item: CommentItem): Settled {
  if (item.kind === 'draft') return null
  const { thread } = item
  if (thread.resolved) return 'resolved'
  if (thread.done) return 'done'
  return thread.place === null && thread.pending === null ? 'outdated' : null
}

/**
 * A choice counts while the thread is settled as it was when it was made, so resolving,
 * marking done or someone writing again lets the state decide anew. `held` is a card the
 * viewer is in or has a draft in, which never folds by itself.
 */
export function isCollapsed(settled: Settled, choice: FoldChoice | undefined, held: boolean): boolean {
  if (choice?.settled === settled) return choice.collapsed
  return settled !== null && !held
}
