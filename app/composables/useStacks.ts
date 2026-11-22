import { nextMatching, stepItem } from '@core/views/navigation'
import type { DashboardItem } from '@core/views/dashboard'
import type { StackPr } from '@core/views/stacks'
import { useWorkspace, whenReady } from './useWorkspace'

const shown = computed(() => {
  const { selection, prTab, currentStack } = useWorkspace()
  return selection.value.kind === 'pr' && prTab.value === 'stack' && currentStack.value !== null
})

/** What the Dashboard lists: the picked repo's stacks and PRs, or every repo's. */
const dashboardItems = computed<DashboardItem[]>(() => {
  const { dashboardItems: byRepo, dashboardRepo } = useWorkspace()
  return dashboardRepo.value ? byRepo.value.get(dashboardRepo.value) ?? [] : [...byRepo.value.values()].flat()
})

/** The PRs on screen, which are loaded together. */
const visiblePrs = computed<StackPr[]>(() => {
  const { selection, currentStack } = useWorkspace()
  if (shown.value && currentStack.value) return currentStack.value.members
  if (selection.value.kind !== 'dashboard') return []
  return dashboardItems.value.flatMap(item => (item.kind === 'stack' ? item.stack.members : [item.pr]))
})

const keyOf = (member: StackPr) => member.pr.key

function members(): StackPr[] {
  return useWorkspace().currentStack.value?.members ?? []
}

/** Steps to another PR of the stack, which keeps PR view on the Stack tab. */
function open(prKey: string) {
  useWorkspace().select({ kind: 'pr', prKey })
}

/** A PR clicked in a stack or on the Dashboard is opened to work on, so it opens on its conversation. */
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
  const next = nextMatching(members(), keyOf, currentKey, m => m.turn === 'yours')
  if (next) open(next.pr.key)
}

let initialized = false

function init() {
  initialized = true
  whenReady(async () => {
    const { loadPrs } = useWorkspace()
    // Keyed by the PRs, so a sync that changes their details doesn't load them again.
    watch(
      () => visiblePrs.value.map(keyOf).join(','),
      () => {
        const byRepo = new Map<string, string[]>()
        for (const { pr } of visiblePrs.value) byRepo.set(pr.repo, [...byRepo.get(pr.repo) ?? [], pr.key])
        for (const [repo, keys] of byRepo) void loadPrs(repo, keys)
      },
      { immediate: true },
    )
  })
}

/** The Stack tab and the Dashboard: what's shown, moving through it, and loading all of it. */
export function useStacks() {
  if (!initialized) init()
  return { shown, dashboardItems, visiblePrs, openPr, step, nextYours }
}
