import { collapseKeys } from '@core/views/collapseKeys'
import { OVERVIEW_GROUP } from '@core/views/threadViews'

// The Links and Threads parts of a PR's list, which fold under their headers. Shared by
// the list and keyboard navigation, so j/k skip what's folded away.
export function usePrParts() {
  const { currentGroups, currentPrLinks } = useWorkspace()
  const { isCollapsed, toggle } = useCollapsed()

  const inPr = computed(() => currentGroups.value.some(g => g.key === OVERVIEW_GROUP))
  const hasDescription = computed(() => currentGroups.value.some(g => g.key === OVERVIEW_GROUP && g.threads.length > 0))
  const hasLinks = computed(() => inPr.value && currentPrLinks.value.length > 0)
  /** The Threads header only shows with something above it, and threads only fold under it. */
  const hasThreadsHeader = computed(() => hasDescription.value || hasLinks.value)

  const linksCollapsed = computed(() => isCollapsed(collapseKeys.prPart('links'), false))
  const threadsCollapsed = computed(() => hasThreadsHeader.value && isCollapsed(collapseKeys.prPart('threads'), false))

  return {
    hasLinks,
    hasThreadsHeader,
    linksCollapsed,
    threadsCollapsed,
    toggleLinks: () => toggle(collapseKeys.prPart('links'), false),
    toggleThreads: () => toggle(collapseKeys.prPart('threads'), false),
  }
}
