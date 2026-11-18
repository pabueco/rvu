import type { ThreadView } from '@core/domain/threadView'
import { nextNeedingYou, stepItem, threadKeyOf } from '@core/views/navigation'
import { collapseKeys } from '@core/views/collapseKeys'
import { groupCollapseKey, visibleItems } from '@core/views/threadGroups'

const focusRequest = ref(0)
/** A new object each time, so quoting the same text twice still counts. */
const quoteRequest = shallowRef<{ text: string } | null>(null)
let lastIndex = 0

export function useThreadNavigation() {
  const { currentGroups, currentThreadTree, selectedThreadKey, stepToThread, select, threads, setFolderFilter } = useWorkspace()
  const { isCollapsed } = useCollapsed()

  /** What's on screen in the middle pane, in order. */
  const visibleThreads = computed<ThreadView[]>(() => {
    if (currentThreadTree.value) {
      return visibleItems(currentThreadTree.value, node => isCollapsed(groupCollapseKey(node), false))
    }
    return currentGroups.value.flatMap(group =>
      group.label && isCollapsed(collapseKeys.threadSection(group.key), group.collapsedByDefault ?? false) ? [] : group.threads)
  })

  function open(view: ThreadView | null) {
    if (!view) return
    lastIndex = visibleThreads.value.findIndex(t => t.thread.key === view.thread.key)
    stepToThread(view)
  }

  return {
    visibleThreads,
    focusRequest,
    quoteRequest,
    step(direction: 1 | -1) {
      open(stepItem({
        items: visibleThreads.value,
        keyOf: threadKeyOf,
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
      // Selecting clears this, and with a filter the open thread can be all that's left to see.
      const from = selectedThreadKey.value
      select({ kind: 'folder', id: 'inbox' })
      void nextTick(() => {
        const next = nextNeedingYou(visibleThreads.value, from)
        if (next) return open(next)
        // What's left is behind the inbox's filter, and this key is for reaching everything.
        void setFolderFilter('inbox', 'all')
        void nextTick(() => open(nextNeedingYou(visibleThreads.value, from)))
      })
    },
    requestReplyFocus() {
      focusRequest.value++
    },
    requestQuote(text: string) {
      quoteRequest.value = { text }
    },
  }
}
