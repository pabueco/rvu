import type { Finding } from '@core/agents/findings'
import type { Part } from '@core/agents/parts'
import { newestReview, type Review } from '@core/agents/review'
import { collapseKeys } from '@core/views/collapseKeys'
import { stepItem } from '@core/views/navigation'
import { linkedFindings, partGroupFoldedByDefault, partOrder, type PartGroup } from '@core/views/partList'
import { usePreferences } from './usePreferences'
import { allReviews } from './useAgentReviews'
import { useAgentFindings } from './useAgentFindings'
import { useCollapsed } from './useCollapsed'
import { useWorkspace } from './useWorkspace'
import { whenReady } from './workspace/services'

// The reviews and findings are read only inside functions: useAgentReviews reaches this module again through
// its notifications, so neither is there yet while this one loads.

const { setAgentSegment } = usePreferences()

/** The newest review of the PR whose scope maps, in any state: a map that stopped halfway still shows. */
const mapReviewOf = (prKey: string): Review | null =>
  newestReview(allReviews.value.filter(review => review.prKey === prKey && review.scope !== 'findings'))

const shownMap = computed(() => {
  const prKey = useWorkspace().currentPr.value?.key
  return prKey ? mapReviewOf(prKey) : null
})

/** The part Agent › Breakdown shows, with the review whose map it's in: every map numbers its parts from p1. */
const selection = shallowRef<{ reviewId: string; partId: string } | null>(null)

/** One for the whole app: the selected part of the map shown, or null when the selection is another map's. */
const selectedPartId = computed({
  get: () => (selection.value?.reviewId === shownMap.value?.id ? (selection.value?.partId ?? null) : null),
  set: partId => {
    const reviewId = shownMap.value?.id
    selection.value = reviewId && partId ? { reviewId, partId } : null
  },
})

const selectedPart = computed(() => shownMap.value?.parts.find(part => part.id === selectedPartId.value) ?? null)

const isFolded = (prKey: string, group: PartGroup) =>
  useCollapsed().isCollapsed(collapseKeys.partGroup(group, prKey), partGroupFoldedByDefault(group))

const toggleGroup = (prKey: string, group: PartGroup) =>
  useCollapsed().toggle(collapseKeys.partGroup(group, prKey), partGroupFoldedByDefault(group))

/** The shown map's parts in view, as the list shows them. */
function partsInView(map: Review): Part[] {
  return partOrder(map.parts, group => isFolded(map.prKey, group))
}

/** `j` and `k`: through the parts in view. */
function step(direction: 1 | -1) {
  const map = shownMap.value
  if (!map) return

  const next = stepItem(
    { items: partsInView(map), keyOf: part => part.id, currentKey: selectedPartId.value, lastIndex: 0 },
    direction,
  )
  if (next) selectedPartId.value = next.id
}

/** The part's findings, at the shown map's head. */
function partFindings(part: Part): Finding[] {
  const map = shownMap.value
  if (!map) return []

  return linkedFindings(part, useAgentFindings().findingsOf(map.prKey), map.head)
}

/** Agent › Breakdown on its PR, with the part selected while its review's map is the one shown. */
function openPart(prKey: string, reviewId: string, partId: string) {
  const { openPr, prTab } = useWorkspace()
  openPr(prKey)
  prTab.value = 'agent'
  void setAgentSegment('breakdown')
  selection.value = { reviewId, partId }
}

function start() {
  // Lives as long as the app, not as long as the component that first asked for the parts.
  effectScope(true).run(() => {
    // A map opens on its first part in view, and so does losing the one shown.
    watch(
      [shownMap, selectedPartId],
      ([map, selected]) => {
        if (map?.parts.some(part => part.id === selected)) return
        selectedPartId.value = map ? (partsInView(map)[0]?.id ?? null) : null
      },
      { immediate: true },
    )
  })
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(start)
}

/** Agent › Breakdown: the map it shows, the part selected, and its folded groups. */
export function useAgentParts() {
  init()
  return {
    mapReviewOf,
    shownMap,
    selectedPartId,
    selectedPart,
    isFolded,
    toggleGroup,
    step,
    partFindings,
    openPart,
  }
}
