import { nextMatching, stepItem } from '@core/views/navigation'
import type { StackPr, StackView } from '@core/views/stacks'
import { useWorkspace, whenReady } from './useWorkspace'

const shown = computed(() => {
  const { selection, prTab, currentStack } = useWorkspace()
  return selection.value.kind === 'pr' && prTab.value === 'stack' && currentStack.value !== null
})

/** What the Stacks page lists from: the picked repo's stacks, or every repo's. */
const pageStacks = computed<StackView[]>(() => {
  const { stackViews, stacksRepo } = useWorkspace()
  return stacksRepo.value ? stackViews.value.get(stacksRepo.value) ?? [] : [...stackViews.value.values()].flat()
})

/** The stacks on screen, whose PRs are loaded together. */
const visibleStacks = computed<StackView[]>(() => {
  const { selection, currentStack } = useWorkspace()
  if (shown.value && currentStack.value) return [currentStack.value]
  return selection.value.kind === 'stacks' ? pageStacks.value.filter(s => s.involved) : []
})

const keyOf = (member: StackPr) => member.pr.key

function members(): StackPr[] {
  return useWorkspace().currentStack.value?.members ?? []
}

/** Steps to another PR of the stack, which keeps PR view on the Stack tab. */
function open(prKey: string) {
  useWorkspace().select({ kind: 'pr', prKey })
}

/** A PR clicked in a stack is opened to work on, so it opens on its conversation. */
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
      () => visibleStacks.value.map(stack => stack.members.map(keyOf).join(',')).join('\n'),
      () => {
        const byRepo = new Map<string, string[]>()
        for (const stack of visibleStacks.value) byRepo.set(stack.repo, [...byRepo.get(stack.repo) ?? [], ...stack.members.map(keyOf)])
        for (const [repo, keys] of byRepo) void loadPrs(repo, keys)
      },
      { immediate: true },
    )
  })
}

/** The Stack tab and the Stacks page: what's shown, moving through it, and loading all of it. */
export function useStacks() {
  if (!initialized) init()
  return { shown, pageStacks, openPr, step, nextYours }
}
