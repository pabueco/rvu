import { isUnread } from '@core/actions/run'
import type { ThreadView } from '@core/domain/threadView'
import { draftThreadKey } from '@core/drafts/drafts'
import { nextMatching, nextNeedingYou, nextUnsettled, stepItem, threadKeyOf } from '@core/views/navigation'
import { collapseKeys } from '@core/views/collapseKeys'
import { groupCollapseKey, visibleItems, type GroupNode } from '@core/views/threadGroups'
import { useActionRuns } from './useActionRuns'
import { useCollapsed } from './useCollapsed'
import { useConversationSince } from './useConversationSince'
import { useDrafts } from './useDrafts'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { canMarkDone } from './workspace/threadActions'

const focusRequest = ref(0)
/** A new object each time, so quoting the same text twice still counts. For one thread's reply box. */
const quoteRequest = shallowRef<{ threadKey: string; text: string } | null>(null)
/** For one thread's reply box, which clears it once it has taken the text. */
const appendRequest = shallowRef<{ threadKey: string; text: string } | null>(null)
let lastIndex = 0

/** Asks the open thread's reply box to take the focus. Needs no setup, so it works after an `await`. */
export function requestReplyFocus() {
  focusRequest.value++
}

/**
 * Asks the thread's reply box to add the text at its end, as the box owns its text while it's
 * open. Says whether one on screen took it. Needs no setup.
 */
export async function requestAppend(threadKey: string, text: string): Promise<boolean> {
  const request = { threadKey, text }
  appendRequest.value = request
  // A box's watcher runs before this resolves.
  await nextTick()
  if (appendRequest.value !== request) return true

  appendRequest.value = null
  return false
}

export function useThreadNavigation() {
  const {
    currentThreadTree,
    selectedThreadKey,
    stepToThread,
    select,
    threads,
    findThread,
    markDone,
    clearOverride,
    setResolved,
  } = useWorkspace()
  const { setFolderFilter } = usePreferences()
  const { isCollapsed } = useCollapsed()
  const { writtenDrafts, draftTree, openDraft } = useDrafts()
  const { folderEntryList, folderEntryTree, selectedRunId } = useActionRuns()
  // On a PR page, the threads the starting point leaves listed, and below its line those it leaves quiet.
  const { groups, belowLine } = useConversationSince()

  const shownOf = <T>(tree: GroupNode<T>[]) => visibleItems(tree, node => isCollapsed(groupCollapseKey(node), false))

  /** What's on screen in the middle pane, in order. */
  const visibleThreads = computed<ThreadView[]>(() => {
    if (currentThreadTree.value) return shownOf(currentThreadTree.value)

    const listed = groups.value.flatMap(group =>
      group.label && isCollapsed(collapseKeys.threadSection(group.key), group.collapsedByDefault ?? false)
        ? []
        : group.threads,
    )
    return [...listed, ...belowLine.value.flatMap(group => group.threads)]
  })

  /** The Drafts folder's, as threads, since opening a draft opens its thread. Each thread once. */
  const visibleDraftThreads = computed<ThreadView[]>(() => {
    const drafts = draftTree.value ? shownOf(draftTree.value) : writtenDrafts.value
    const keys = new Set(drafts.map(draftThreadKey))
    return [...keys].flatMap(key => findThread(key) ?? [])
  })

  /** The Actions folder's runs. Its reviews are links to their PRs, which stepping would leave the folder for. */
  const visibleRuns = computed(() => {
    const entries = folderEntryTree.value ? shownOf(folderEntryTree.value) : folderEntryList.value
    return entries.flatMap(entry => (entry.kind === 'run' ? [entry.run] : []))
  })

  function open(view: ThreadView | null) {
    if (!view) return
    lastIndex = visibleThreads.value.findIndex(t => t.thread.key === view.thread.key)
    stepToThread(view)
  }

  /** In this list if it has one, otherwise from the inbox. */
  async function openNextNeedingYou() {
    const here = nextNeedingYou(visibleThreads.value, selectedThreadKey.value)
    if (here) {
      open(here)
      return
    }
    const anywhere = nextNeedingYou(threads.value, selectedThreadKey.value)
    if (!anywhere) return

    // Selecting clears this, and with a filter the open thread can be all that's left to see.
    const from = selectedThreadKey.value
    select({ kind: 'folder', id: 'inbox' })
    await nextTick()
    const next = nextNeedingYou(visibleThreads.value, from)
    if (next) {
      open(next)
      return
    }

    // What's left is behind the inbox's filter, and this key is for reaching everything.
    void setFolderFilter('inbox', 'all')
    await nextTick()
    open(nextNeedingYou(visibleThreads.value, from))
  }

  /**
   * Settling the open thread goes on to the next one still open, as marking a file seen does.
   */
  async function settleAndAdvance(view: ThreadView, settle: () => void | Promise<void>) {
    const isOpen = view.thread.key === selectedThreadKey.value
    // Picked first: once settled, the thread may have left the list.
    const next = isOpen ? nextUnsettled(visibleThreads.value, view.thread.key) : null
    await settle()
    // Not if the viewer moved on while it was being saved.
    if (next && selectedThreadKey.value === view.thread.key) open(next)
  }

  async function markDoneAndAdvance(view: ThreadView) {
    if (canMarkDone(view)) await settleAndAdvance(view, () => markDone(view))
  }

  async function toggleDone(view: ThreadView) {
    if (view.overridden) return clearOverride(view)
    await markDoneAndAdvance(view)
  }

  /** Doesn't wait for GitHub: the thread shows resolved at once, and a failure comes as a toast. */
  async function toggleResolved(view: ThreadView) {
    if (view.thread.isResolved) {
      setResolved(view, false)
      return
    }
    await settleAndAdvance(view, () => setResolved(view, true))
  }

  return {
    focusRequest,
    quoteRequest,
    appendRequest,
    openDraft,
    step: (direction: 1 | -1) => {
      open(
        stepItem(
          {
            items: visibleThreads.value,
            keyOf: threadKeyOf,
            currentKey: selectedThreadKey.value,
            lastIndex,
          },
          direction,
        ),
      )
    },
    nextNeedingYou: () => void openNextNeedingYou(),
    markDone: markDoneAndAdvance,
    toggleDone,
    toggleResolved,
    stepDraft: (direction: 1 | -1) => {
      const next = stepItem(
        { items: visibleDraftThreads.value, keyOf: threadKeyOf, currentKey: selectedThreadKey.value, lastIndex: 0 },
        direction,
      )
      if (next) stepToThread(next)
    },
    stepRun: (direction: 1 | -1) => {
      const next = stepItem(
        { items: visibleRuns.value, keyOf: run => run.id, currentKey: selectedRunId.value, lastIndex: 0 },
        direction,
      )
      if (next) selectedRunId.value = next.id
    },
    nextUnreadRun: () => {
      const next = nextMatching(visibleRuns.value, run => run.id, selectedRunId.value, isUnread)
      if (next) selectedRunId.value = next.id
    },
    requestReplyFocus,
    requestQuote: (threadKey: string, text: string) => {
      quoteRequest.value = { threadKey, text }
    },
  }
}
