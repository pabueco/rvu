import { plural } from '../domain/words'
import type { StartingPointChoice } from '../domain/startingPoint'
import type { PrPush } from '../domain/prPushes'
import { GONE_NOTE } from './changesSince'
import { pushActorOf, type ChangesState } from './summaryCard'
import { UNKNOWN_PARENT } from './threadChanges'

/** What follows the starting point in the Files status line, and the sentence behind it. */
export function sinceStatus(
  changes: ChangesState | null,
  fellBack: boolean,
  pushes: number,
): { text: string; tip: string | null } {
  if (fellBack || changes?.kind === 'gone') return { text: 'Earlier version gone', tip: GONE_NOTE }

  switch (changes?.kind) {
    case 'loading':
      return { text: 'Comparing…', tip: null }
    case 'failed':
      return { text: 'Couldn’t compare', tip: changes.reason }
    case 'unknown_parent':
      return { text: 'Can’t tell what changed', tip: UNKNOWN_PARENT }
    default:
      return { text: plural(pushes, 'push', 'pushes'), tip: null }
  }
}

/** The paths changed since the starting point, or null when the list shouldn't split: on All changes, and unless the comparison is ready. */
export function changedSince(changes: ChangesState | null): ReadonlySet<string> | null {
  return changes?.kind === 'ready' ? new Set(changes.changes.files) : null
}

/** The folded group's line: what didn't change, since where the list starts. */
export function unchangedLabel(count: number, choice: StartingPointChoice, pushes: PrPush[]): string {
  const files = plural(count, 'file')

  switch (choice.kind) {
    case 'all':
      return `${files} unchanged`
    case 'review':
      return `${files} unchanged since your review`
    case 'looked':
      return `${files} unchanged since you looked`
    case 'push': {
      const actor = pushActorOf(choice.key, pushes)
      return actor ? `${files} unchanged from ${actor}’s push on` : `${files} unchanged from that push on`
    }
  }
}
