import type { ChangesState } from '@core/views/changesSince'
import { collapseKeys } from '@core/views/collapseKeys'
import {
  filterGroups,
  quietLine as quietLineOf,
  sinceTime,
  type CompareStatus,
  type SinceFilter,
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
  const { choice, point, pushes, words } = useStartingPoint()
  const { isCollapsed, toggle } = useCollapsed()

  /** Null off a PR page and on All changes. */
  const filter = computed(() => {
    const from = point.value
    if (selection.value.kind !== 'pr' || from.kind === 'all') return null

    return {
      since: sinceTime(choice.value, from, pushes.value),
      label: pointLabel(choice.value, words.value),
      // A push starts at its own marker.
      inclusive: choice.value.kind === 'push',
    }
  })

  const status = computed(() => compareStatus(summaryChanges.value))

  const sinceFilter = computed<SinceFilter | null>(() => {
    if (!filter.value) return null

    const changes = summaryChanges.value
    const changedThreads = changes?.kind === 'ready' ? new Set(changes.changes.threads) : null
    return { since: filter.value.since, changedThreads }
  })

  const filtered = computed(() => sinceFilter.value && filterGroups(currentGroups.value, sinceFilter.value))

  const quietKey = () => collapseKeys.quietThreads(currentPr.value?.key ?? '')

  const quietFolded = computed(() => isCollapsed(quietKey(), true))

  /** `currentGroups`, or while there's a filter, the listed threads in their sections, above the quiet line. */
  const groups = computed(() => filtered.value?.groups ?? currentGroups.value)

  const quiet = computed(() => filtered.value?.quietGroups.flatMap(group => group.threads) ?? [])

  const quietLine = computed(() => {
    if (!filtered.value) return null

    return quietLineOf(quiet.value, {
      when: sinceWhen(choice.value, words.value),
      viewer: viewer.value?.login ?? '',
      status: status.value,
    })
  })

  const comparing = computed(() => filter.value !== null && status.value === 'loading')

  /** Whether the quiet line has threads to open. While comparing, or when a failed compare left none, it only says so. */
  const quietOpens = computed(() => !comparing.value && quiet.value.length > 0)

  /**
   * The quiet threads in their sections, below the line once it's unfolded. The line folds them, so their sections
   * don't. A line that only says something has nothing below it.
   */
  const belowLine = computed(() =>
    filtered.value && quietOpens.value && !quietFolded.value ? filtered.value.quietGroups : [],
  )

  /** The Conversation tab's count while filtered, else null. */
  const listedCount = computed(() => filtered.value?.listed ?? null)

  return {
    filter,
    groups,
    belowLine,
    quiet,
    quietLine,
    quietFolded,
    quietOpens,
    /** Comparing since the starting point: the line folds nothing yet, and the counts aren't known. */
    comparing,
    toggleQuiet: () => toggle(quietKey(), true),
    listedCount,
  }
}
