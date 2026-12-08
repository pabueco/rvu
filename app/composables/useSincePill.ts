import { isYourMove } from '@core/domain/stackTurn'
import { pillLabel, pillPushes } from '@core/views/sincePill'
import { suggestionChanges } from './usePrSummary'
import { useStartingPoint } from './useStartingPoint'
import { useWorkspace } from './useWorkspace'

/** The pill before the starting point picker: on All changes, it offers the reference someone else pushed code since (spec §2). */
export function useSincePill() {
  const { viewer, currentProgress, currentSubject } = useWorkspace()
  const { choice, suggestion, words, pick } = useStartingPoint()

  /** Blue when it's the viewer's move: on the PR, or on any of the stack's PRs. */
  const yourMove = computed(() => {
    const subject = currentSubject.value
    if (subject?.kind === 'stack') return subject.stack.members.some(m => isYourMove(m.turn))

    return currentProgress.value?.tone === 'action'
  })

  const pill = computed<{ label: string; color: 'primary' | 'neutral' } | null>(() => {
    const suggested = suggestion.value
    if (choice.value.kind !== 'all' || !suggested) return null

    // Shown once the comparison is in, so its count never jumps.
    const count = pillPushes(suggestionChanges.value, viewer.value?.login ?? '')
    if (count === 0) return null

    return {
      label: pillLabel(count, suggested.choice, words.value),
      color: yourMove.value ? 'primary' : 'neutral',
    }
  })

  function take() {
    if (suggestion.value) pick(suggestion.value.choice)
  }

  return { pill, take }
}
