import { computed, shallowRef } from 'vue'
import type { SelectionTally } from '@core/domain/bulkEdit'
import { nextPickState, pickChanges, pickHint, startStates, type PickState } from '~/lib/mixedPick'

/** For several PRs, how many have each value that's only on some of them. */
export type MixedPicks = Pick<SelectionTally, 'partly' | 'total'>

/**
 * What a picker's rows stand at while it's open: each on all, some or none of the PRs it
 * changes. `picked` is what the menu shows ticked. Setting it moves the one row the menu
 * toggled to its next state, so a mixed row can come back to mixed.
 */
export function useMixedPick() {
  const started = shallowRef<Record<string, PickState>>({})
  const states = shallowRef<Record<string, PickState>>({})

  const stateOf = (value: string) => states.value[value] ?? 'none'
  const startedAs = (value: string) => started.value[value] ?? 'none'

  const picked = computed<string[]>({
    get: () => Object.keys(states.value).filter(value => states.value[value] === 'all'),
    set: next => {
      const before = picked.value
      const toggled = [...next.filter(v => !before.includes(v)), ...before.filter(v => !next.includes(v))][0]
      if (toggled === undefined) return

      states.value = { ...states.value, [toggled]: nextPickState(stateOf(toggled), startedAs(toggled)) }
    },
  })

  /** Takes what's set when the picker opens, which a sync can't change under it. */
  function start(chosen: string[], mixed?: MixedPicks) {
    started.value = startStates(chosen, mixed)
    states.value = { ...started.value }
  }

  /** The note beside a row, for a picker that changes several PRs. */
  function hint(value: string, mixed: MixedPicks): string | null {
    return pickHint(startedAs(value), stateOf(value), startCount(value, mixed), mixed.total)
  }

  /** How many PRs had the value when the picker opened. */
  function startCount(value: string, mixed: MixedPicks): number {
    const from = startedAs(value)
    if (from === 'some') return mixed.partly[value] ?? 0
    return from === 'all' ? mixed.total : 0
  }

  return {
    picked,
    start,
    /** Whether the row is on some of the PRs. */
    isMixed: (value: string) => stateOf(value) === 'some',
    /** Whether the row is no longer where it started. */
    isChanged: (value: string) => stateOf(value) !== startedAs(value),
    hint,
    changes: () => pickChanges(started.value, states.value),
  }
}
