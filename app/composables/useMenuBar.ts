import { filterByRole, roleCounts } from '@core/views/roleFilter'
import { prGroupHeader, threadCard, type PrGroupHeader } from '@core/views/threadCard'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { inboxView, runView } from '@core/views/threadViews'
import { emitTo, listen } from '@tauri-apps/api/event'
import { errorText } from '~/errorText'
import {
  MENU_BAR_ACTION,
  MENU_BAR_OPENED,
  MENU_BAR_PANEL,
  MENU_BAR_READY,
  MENU_BAR_STATE,
  type MenuBarAction,
  type MenuBarState,
} from '~/menuBar'
import { menuBarConfigure, openExternal, showMainWindow } from '~/platform/tauri'
import { whenReady } from './useWorkspace'

async function setup() {
  const {
    threads,
    viewer,
    titleParser,
    repos,
    syncStates,
    reloading,
    folderCounts,
    showInMenuBar,
    folderViews,
    setFolderView,
    stackOf,
    folderFilters,
    setFolderFilter,
    roleOf,
    openFromOutside,
    openInPrView,
    markRead,
    markUnread,
    markDone,
    reload,
    refreshIfStale,
    threadUrlFor,
  } = useWorkspace()
  const { draftStatuses } = useDrafts()

  const error = ref<string | null>(null)

  const state = computed<MenuBarState>(() => {
    const inbox = runView(inboxView, threads.value)[0]!.threads
    const filter = folderFilters.value.inbox
    const views = filterByRole(inbox, filter, roleOf.value)
    const items = views.map(view =>
      threadCard(view, viewer.value?.login ?? '', titleParser.value, draftStatuses.value.get(view.thread.key)),
    )
    const headers: Record<string, PrGroupHeader> = {}
    for (const { pr } of views) headers[pr.key] ??= prGroupHeader(pr, titleParser.value)
    return {
      filter,
      counts: roleCounts(inbox, roleOf.value),
      items,
      tree: folderViews.value.inbox === 'grouped' ? groupByStackAndPr(items, item => item.prKey, stackOf.value) : null,
      headers,
      sync: repos.value.flatMap(repo => {
        const sync = syncStates.value[repo]
        return sync
          ? [
              {
                syncing: sync.syncing,
                pending: sync.pending,
                lastSyncedAt: sync.lastSyncedAt,
                offline: sync.offline,
                error: sync.error,
              },
            ]
          : []
      }),
      reloading: reloading.value,
      error: error.value,
    }
  })

  const send = () => void emitTo(MENU_BAR_PANEL, MENU_BAR_STATE, state.value)

  async function run(action: MenuBarAction) {
    if (action.kind === 'toggleGrouped')
      return setFolderView('inbox', folderViews.value.inbox === 'grouped' ? 'flat' : 'grouped')
    if (action.kind === 'setFilter') return setFolderFilter('inbox', action.filter)
    if (action.kind === 'reload') return reload()
    if (action.kind === 'openApp') return showMainWindow()
    // Ahead of the lookup, because if the thread has moved on this still opens the inbox.
    if (action.kind === 'open') {
      await showMainWindow()
      return openFromOutside(action.threadKey)
    }
    const { threadKey } = action
    const view = threads.value.find(t => t.thread.key === threadKey)
    if (!view) return
    switch (action.kind) {
      case 'browser':
        return openExternal(threadUrlFor(view))
      case 'prView':
        await showMainWindow()
        return openInPrView(view)
      case 'read':
        return markRead(view)
      case 'unread':
        return markUnread(view)
      case 'done':
        return markDone(view)
    }
  }

  async function runReportingError(action: MenuBarAction) {
    error.value = null
    try {
      await run(action)
    } catch (e) {
      error.value = errorText(e)
    }
  }

  await listen<MenuBarAction>(MENU_BAR_ACTION, ({ payload }) => void runReportingError(payload))
  // Before the panel can exist, so its first request can't be missed.
  await listen(MENU_BAR_READY, send)
  await listen(MENU_BAR_OPENED, refreshIfStale)

  watch(state, send)
  watch(
    [showInMenuBar, () => folderCounts.value.inbox],
    ([visible, count]) => {
      void menuBarConfigure(visible, count)
    },
    { immediate: true },
  )
}

let initialized = false

/** The main window's side of the menu bar item. It owns the data, and the panel only shows it. */
export function useMenuBar() {
  if (initialized) return
  initialized = true
  whenReady(setup)
}
