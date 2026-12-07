import type { ThreadView } from '../domain/threadView'
import type { ChangesState } from './changesSince'

/** The open comments whose code didn't change, for Copy for agent. Empty while comparing or after a failure. */
export function forAgentThreads(counted: ThreadView[], changes: ChangesState | null): ThreadView[] {
  // A gone starting head has fallen back to All changes, where no comment's code changed.
  if (changes === null || changes.kind === 'gone') return counted
  if (changes.kind !== 'ready') return []

  const changedKeys = new Set(changes.changes.threads)
  return counted.filter(view => !changedKeys.has(view.thread.key))
}
