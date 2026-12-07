// What the pill beside the starting point picker offers: the pushes that came back since the suggested reference.
import type { StartingPointChoice } from '../domain/startingPoint'
import { sameLogin } from '../domain/threadState'
import { plural } from '../domain/words'
import type { ChangesState } from './changesSince'
import { sinceWhen } from './filesSince'
import type { PointWords } from './startingPointMenu'

/** Pushes since the reference by someone other than the viewer that changed the PR's own code. 0 until the comparison is ready. */
export function pillPushes(changes: ChangesState | null, viewer: string): number {
  if (changes?.kind !== 'ready') return 0

  return changes.changes.pushes.filter(
    ({ push, restacked }) => !restacked && !sameLogin(push.actor ?? undefined, viewer),
  ).length
}

/** "2 pushes since your review" */
export function pillLabel(count: number, choice: StartingPointChoice, words: PointWords): string {
  return `${plural(count, 'push', 'pushes')} ${sinceWhen(choice, words)}`
}
