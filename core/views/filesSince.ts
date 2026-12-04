import { plural } from '../domain/words'
import type { StartingPointChoice } from '../domain/startingPoint'
import type { PrPush } from '../domain/prPushes'
import { GONE_NOTE } from './changesSince'
import { pointLabel, pushActorOf, type ChangesState } from './summaryCard'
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

const WHOLE_CHANGE = 'This is the PR’s whole change.'

/** The diff's note on a file that didn't change since the starting point. */
export function unchangedNote(choice: StartingPointChoice, pushes: PrPush[]): string {
  return `Unchanged ${sinceWhen(choice, pushes)}. ${WHOLE_CHANGE}`
}

/** The diff's note when the comparison couldn't say what changed since the starting point. */
export function notComparedNote(
  choice: StartingPointChoice,
  pushes: PrPush[],
  changes: Extract<ChangesState, { kind: 'failed' | 'unknown_parent' | 'gone' }>,
): string {
  // The status line's words, whose reason is in its tooltip.
  const status = sinceStatus(changes, false, 0).text
  return cantShowSince(choice, pushes, lowerFirst(status))
}

/** The diff's note when the file's versions couldn't be read, with git's reason. */
export function unreadNote(choice: StartingPointChoice, pushes: PrPush[], reason: string): string {
  return cantShowSince(choice, pushes, reason.replace(/\.$/, ''))
}

function cantShowSince(choice: StartingPointChoice, pushes: PrPush[], why: string): string {
  return `Can’t show only what changed ${sinceWhen(choice, pushes)}: ${why}. ${WHOLE_CHANGE}`
}

/** "since your review", "from jonas’s push": the starting point's label, inside a sentence. */
const sinceWhen = (choice: StartingPointChoice, pushes: PrPush[]) => lowerFirst(pointLabel(choice, pushes))

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
