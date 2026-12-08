import { isYourMove, type Turn } from '@core/domain/stackTurn'
import { keysByRepo } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import { nextMatching, stepItem } from '@core/views/navigation'
import { filterOverview, groupByTurn, overviewRows, type OverviewItem, type OverviewRow } from '@core/views/overview'
import { stackPosition, type StackPr, type StackView } from '@core/views/stacks'
import { useCollapsed } from './useCollapsed'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { whenReady } from './workspace/services'

/** A stack page on its PRs tab. */
const prsShown = computed(() => {
  const { selection, stackTab, selectedStack } = useWorkspace()
  return selection.value.kind === 'stack' && stackTab.value === 'prs' && selectedStack.value !== null
})

/** What the Overview lists: the picked repo's stacks and PRs, or every repo's. */
const overviewItems = computed<OverviewItem[]>(() => {
  const { overviewItems: byRepo, overviewRepo } = useWorkspace()
  return overviewRepo.value ? (byRepo.value.get(overviewRepo.value) ?? []) : [...byRepo.value.values()].flat()
})

/** The Overview's items by whose move it is, as its filter and sort have them. */
const overviewGroups = computed(() => {
  const { overviewFilter, overviewSort } = usePreferences()
  return groupByTurn(filterOverview(overviewItems.value, overviewFilter.value), overviewSort.value)
})

const stackCollapseKey = (stack: StackView) => collapseKeys.overviewStack(stack.key)
/** Stacks start collapsed, and so does the Draft group, which is the viewer's least urgent. */
const isStackOpen = (stack: StackView) => !useCollapsed().isCollapsed(stackCollapseKey(stack), true)
const groupCollapsedByDefault = (turn: Turn) => turn === 'draft'
const isGroupCollapsed = (turn: Turn) =>
  useCollapsed().isCollapsed(collapseKeys.overviewGroup(turn), groupCollapsedByDefault(turn))
const toggleStack = (stack: StackView) => useCollapsed().toggle(stackCollapseKey(stack), true)
const toggleGroup = (turn: Turn) =>
  useCollapsed().toggle(collapseKeys.overviewGroup(turn), groupCollapsedByDefault(turn))
const setStacksOpen = (stacks: StackView[], open: boolean) =>
  useCollapsed().setCollapsed(stacks.map(stackCollapseKey), !open)

const overviewRowList = computed(() => overviewRows(overviewGroups.value, isGroupCollapsed, isStackOpen))

/** The Overview's highlighted row, which the keys move and open. Clicking a row moves it too. */
const overviewCursor = ref<string | null>(null)
let overviewLastIndex = 0

function highlight(row: OverviewRow | null) {
  if (!row) return
  overviewLastIndex = overviewRowList.value.findIndex(r => r.key === row.key)
  overviewCursor.value = row.key
}

const overview = {
  step: (direction: 1 | -1) =>
    highlight(
      stepItem(
        {
          items: overviewRowList.value,
          keyOf: row => row.key,
          currentKey: overviewCursor.value,
          lastIndex: overviewLastIndex,
        },
        direction,
      ),
    ),
  nextYours: () =>
    highlight(
      nextMatching(
        overviewRowList.value,
        row => row.key,
        overviewCursor.value,
        row => isYourMove(row.turn),
      ),
    ),
  /** A PR opens, or while picking PRs is picked. A stack opens or closes. */
  openHighlighted(selection: { selecting: Readonly<Ref<boolean>>; toggle: (prKey: string) => void }) {
    const row = overviewRowList.value.find(r => r.key === overviewCursor.value)
    if (!row) return
    if (row.kind === 'stack') {
      toggleStack(row.stack)
      return
    }
    if (selection.selecting.value) selection.toggle(row.key)
    else useWorkspace().openPr(row.key)
  },
}

/** The stack page's highlighted PR, which the keys move and open. Opening a PR moves it too. */
const pageCursor = ref<string | null>(null)
/** The turn chip hovered in the stack page's header, whose PRs the list highlights. */
const pageHighlight = ref<Turn | null>(null)

const keyOf = (member: StackPr) => member.pr.key
const pageMembers = () => useWorkspace().selectedStack.value?.members ?? []

function highlightMember(member: StackPr | null) {
  if (member) pageCursor.value = member.pr.key
}

const page = {
  cursor: pageCursor,
  highlight: pageHighlight,
  step: (direction: 1 | -1) =>
    highlightMember(stepItem({ items: pageMembers(), keyOf, currentKey: pageCursor.value, lastIndex: 0 }, direction)),
  /** The next PR that's the viewer's move, top first, wrapping around. */
  nextYours: () => highlightMember(nextMatching(pageMembers(), keyOf, pageCursor.value, m => isYourMove(m.turn))),
  /** Opens the PR's stack with the cursor on that PR, so J and K go on from where the viewer was. */
  openFrom: (prKey: string) => {
    pageCursor.value = prKey
    useWorkspace().openStack(prKey)
  },
  /** Highlights it first, so coming back to the page finds the cursor where it was. */
  open: (prKey: string) => {
    pageCursor.value = prKey
    useWorkspace().openPr(prKey)
  },
  /** Opens the highlighted PR, or while picking PRs picks it. */
  openHighlighted(selection: { selecting: Readonly<Ref<boolean>>; toggle: (prKey: string) => void }) {
    const prKey = pageCursor.value
    if (!prKey || !pageMembers().some(m => keyOf(m) === prKey)) return
    if (selection.selecting.value) selection.toggle(prKey)
    else page.open(prKey)
  },
}

/** The PRs on screen, which are loaded together. */
const visiblePrs = computed<StackPr[]>(() => {
  const { selection, selectedStack } = useWorkspace()
  // On every tab of a stack page, as each one reads all of its PRs.
  if (selection.value.kind === 'stack' && selectedStack.value) return selectedStack.value.members
  if (selection.value.kind !== 'overview') return []
  return overviewItems.value.flatMap(item => (item.kind === 'stack' ? item.stack.members : [item.pr]))
})

/** Steps from the PR on screen to the one above or below it in its stack, which stops at the ends. */
function stepPr(direction: 'up' | 'down') {
  const { selection, currentPr, currentStack, select } = useWorkspace()
  if (selection.value.kind !== 'pr' || !currentPr.value || !currentStack.value) return

  const target = stackPosition(currentStack.value, currentPr.value.key)?.[direction]
  if (target) select({ kind: 'pr', prKey: target.pr.key })
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(() => {
    const { loadPrs } = useWorkspace()
    // Keyed by the PRs, so a sync that changes their details doesn't load them again.
    watch(
      () => visiblePrs.value.map(keyOf).join(','),
      () => {
        for (const [repo, keys] of keysByRepo(visiblePrs.value.map(row => row.pr))) void loadPrs(repo, keys)
      },
      { immediate: true },
    )
  })
}

/** The stack page and the Overview: what's shown, moving through it, and loading all of it. */
export function useStacks() {
  init()
  return {
    prsShown,
    page,
    stepPr,
    overviewItems,
    visiblePrs,
    overviewGroups,
    overviewRows: overviewRowList,
    overviewCursor,
    overview,
    isStackOpen,
    isGroupCollapsed,
    toggleStack,
    toggleGroup,
    setStacksOpen,
  }
}
