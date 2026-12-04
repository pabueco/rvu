import { plural } from '../domain/words'
import { GONE_NOTE } from './changesSince'
import type { ChangesState } from './summaryCard'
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
