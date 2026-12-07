import type { ChangesState } from '@core/views/changesSince'
import { collapseKeys } from '@core/views/collapseKeys'
import {
  filterGroups,
  quietLine as quietLineOf,
  sinceTime,
  type CompareStatus,
  type FilteredGroups,
} from '@core/views/conversationSince'
import { sinceWhen } from '@core/views/filesSince'
import { pointLabel } from '@core/views/startingPointMenu'
import { summaryChanges } from './usePrSummary'
import { useCollapsed } from './useCollapsed'
import { useStartingPoint } from './useStartingPoint'
import { useWorkspace } from './useWorkspace'

/** A starting point that fell back to All changes is never filtered by, so `gone` doesn't reach here. */
function compareStatus(changes: ChangesState | null): CompareStatus {
  if (!changes || changes.kind === 'loading') return 'loading'
  return changes.kind === 'ready' ? 'ready' : 'failed'
}

/** The Conversation tab of the PR on screen, narrowed to the threads that changed since the starting point. */
export function useConversationSince() {
  const { selection, currentPr, currentGroups, viewer } = useWorkspace()
  const { choice, point, pushes } = useStartingPoint()
  const { isCollapsed, toggle } = useCollapsed()

  /** Null off a PR page and on All changes. */
  const filter = computed(() => {
    const from = point.value
    if (selection.value.kind !== 'pr' || from.kind === 'all') return null

    return { since: sinceTime(choice.value, from, pushes.value), label: pointLabel(choice.value, pushes.value) }
  })

  const status = computed(() => compareStatus(summaryChanges.value))

  const filtered = computed<FilteredGroups | null>(() => {
    if (!filter.value) return null

    const changes = summaryChanges.value
    const changedThreads = changes?.kind === 'ready' ? new Set(changes.changes.threads) : null
    return filterGroups(currentGroups.value, { since: filter.value.since, changedThreads })
  })

  const quietKey = () => collapseKeys.quietThreads(currentPr.value?.key ?? '')

  const quietFolded = computed(() => isCollapsed(quietKey(), true))

  /** `currentGroups`, filtered while there's a filter and the quiet line is folded. */
  const groups = computed(() => {
    if (!filtered.value || !quietFolded.value) return currentGroups.value
    return filtered.value.groups
  })

  const quiet = computed(() => filtered.value?.quiet ?? [])

  const quietLine = computed(() => {
    if (!filtered.value) return null

    return quietLineOf(filtered.value.quiet, {
      when: sinceWhen(choice.value, pushes.value),
      viewer: viewer.value?.login ?? '',
      status: status.value,
    })
  })

  /** The Conversation tab's count while filtered, else null. */
  const listedCount = computed(() => filtered.value?.listed ?? null)

  return {
    filter,
    groups,
    quiet,
    quietLine,
    quietFolded,
    /** Comparing, the line folds nothing yet, so there's nothing to open. */
    comparing: computed(() => status.value === 'loading'),
    toggleQuiet: () => toggle(quietKey(), true),
    listedCount,
  }
}
