import { isYourMove, type Turn } from '@core/domain/stackTurn'
import { collapseKeys } from '@core/views/collapseKeys'
import { nextMatching, stepItem } from '@core/views/navigation'
import { filterOverview, groupByTurn, overviewRows, type OverviewItem, type OverviewRow } from '@core/views/overview'
import type { StackPr, StackView } from '@core/views/stacks'
import { useWorkspace, whenReady } from './useWorkspace'

const shown = computed(() => {
  const { selection, prTab, currentStack } = useWorkspace()
  return selection.value.kind === 'pr' && prTab.value === 'stack' && currentStack.value !== null
})

/** What the Overview lists: the picked repo's stacks and PRs, or every repo's. */
const overviewItems = computed<OverviewItem[]>(() => {
  const { overviewItems: byRepo, overviewRepo } = useWorkspace()
  return overviewRepo.value ? (byRepo.value.get(overviewRepo.value) ?? []) : [...byRepo.value.values()].flat()
})

/** The Overview's items by whose move it is, as its filter and sort have them. */
const overviewGroups = computed(() => {
  const { overviewFilter, overviewSort } = useWorkspace()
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
  openHighlighted() {
    const row = overviewRowList.value.find(r => r.key === overviewCursor.value)
    if (!row) return
    if (row.kind === 'stack') {
      toggleStack(row.stack)
      return
    }
    const selection = usePrSelection()
    if (selection.selecting.value) selection.toggle(row.key)
    else openPr(row.key)
  },
}

/** The PRs on screen, which are loaded together. */
const visiblePrs = computed<StackPr[]>(() => {
  const { selection, currentStack } = useWorkspace()
  if (shown.value && currentStack.value) return currentStack.value.members
  if (selection.value.kind !== 'overview') return []
  return overviewItems.value.flatMap(item => (item.kind === 'stack' ? item.stack.members : [item.pr]))
})

const keyOf = (member: StackPr) => member.pr.key

function members(): StackPr[] {
  return useWorkspace().currentStack.value?.members ?? []
}

/** Steps to another PR of the stack, which keeps PR view on the Stack tab. */
function open(prKey: string) {
  useWorkspace().select({ kind: 'pr', prKey })
}

/** A PR clicked in a stack or on the Overview is opened to work on, so it opens on its conversation. */
function openPr(prKey: string) {
  const { prTab, select } = useWorkspace()
  prTab.value = 'conversation'
  select({ kind: 'pr', prKey })
}

function step(direction: 1 | -1) {
  const currentKey = useWorkspace().currentPr.value?.key ?? null
  const next = stepItem({ items: members(), keyOf, currentKey, lastIndex: 0 }, direction)
  if (next && next.pr.key !== currentKey) open(next.pr.key)
}

/** The next PR of the stack that's the viewer's move, wrapping around. */
function nextYours() {
  const currentKey = useWorkspace().currentPr.value?.key ?? null
  const next = nextMatching(members(), keyOf, currentKey, m => isYourMove(m.turn))
  if (next) open(next.pr.key)
}

let initialized = false

function init() {
  initialized = true
  whenReady(() => {
    const { loadPrs } = useWorkspace()
    // Keyed by the PRs, so a sync that changes their details doesn't load them again.
    watch(
      () => visiblePrs.value.map(keyOf).join(','),
      () => {
        const byRepo = new Map<string, string[]>()
        for (const { pr } of visiblePrs.value) byRepo.set(pr.repo, [...(byRepo.get(pr.repo) ?? []), pr.key])
        for (const [repo, keys] of byRepo) void loadPrs(repo, keys)
      },
      { immediate: true },
    )
  })
}

/** The Stack tab and the Overview: what's shown, moving through it, and loading all of it. */
export function useStacks() {
  if (!initialized) init()
  return {
    shown,
    overviewItems,
    visiblePrs,
    openPr,
    step,
    nextYours,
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
