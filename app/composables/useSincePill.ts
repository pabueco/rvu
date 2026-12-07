import { pillLabel, pillPushes } from '@core/views/sincePill'
import { suggestionChanges } from './usePrSummary'
import { useStartingPoint } from './useStartingPoint'
import { useWorkspace } from './useWorkspace'

/** The pill before the starting point picker: on All changes, it offers the reference someone else pushed code since (spec §2). */
export function useSincePill() {
  const { viewer, currentProgress } = useWorkspace()
  const { choice, suggestion, pushes, pick } = useStartingPoint()

  const pill = computed<{ label: string; color: 'primary' | 'neutral' } | null>(() => {
    const suggested = suggestion.value
    if (choice.value.kind !== 'all' || !suggested) return null

    // Shown once the comparison is in, so its count never jumps.
    const count = pillPushes(suggestionChanges.value, viewer.value?.login ?? '')
    if (count === 0) return null

    return {
      label: pillLabel(count, suggested.choice, pushes.value),
      color: currentProgress.value?.tone === 'action' ? 'primary' : 'neutral',
    }
  })

  function take() {
    if (suggestion.value) pick(suggestion.value.choice)
  }

  return { pill, take }
}
