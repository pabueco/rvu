import type { ThreadView } from '@core/domain/threadView'
import { nextNeedingYou, stepThread } from '@core/views/navigation'
import { groupCollapseKey, visibleItems } from '@core/views/threadGroups'

const focusRequest = ref(0)
/** A new object each time, so quoting the same text twice still counts. */
const quoteRequest = shallowRef<{ text: string } | null>(null)
let lastIndex = 0

export function useThreadNavigation() {
  const { currentGroups, currentThreadTree, selectedThreadKey, openThread, select, threads } = useWorkspace()
  const { isCollapsed } = useCollapsed()

  /** What's on screen in the middle pane, in order. */
  const visibleThreads = computed<ThreadView[]>(() => {
    if (currentThreadTree.value) {
      return visibleItems(currentThreadTree.value, node => isCollapsed(groupCollapseKey(node), false))
    }
    return currentGroups.value.flatMap(group =>
      group.label && isCollapsed(`threads:${group.key}`, group.collapsedByDefault ?? false) ? [] : group.threads)
  })

  function open(view: ThreadView | null) {
    if (!view) return
    lastIndex = visibleThreads.value.findIndex(t => t.thread.key === view.thread.key)
    void openThread(view)
  }

  return {
    visibleThreads,
    focusRequest,
    quoteRequest,
    step(direction: 1 | -1) {
      open(stepThread({
        threads: visibleThreads.value,
        currentKey: selectedThreadKey.value,
        lastIndex,
      }, direction))
    },
    /** In this list if it has one, otherwise from the inbox. */
    nextNeedingYou() {
      const here = nextNeedingYou(visibleThreads.value, selectedThreadKey.value)
      if (here) return open(here)
      const anywhere = nextNeedingYou(threads.value, selectedThreadKey.value)
      if (!anywhere) return
      select({ kind: 'folder', id: 'inbox' })
      void nextTick(() => open(nextNeedingYou(visibleThreads.value, null)))
    },
    requestReplyFocus() {
      focusRequest.value++
    },
    requestQuote(text: string) {
      quoteRequest.value = { text }
    },
  }
}
