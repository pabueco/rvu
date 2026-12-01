import { filterByRole, roleCounts } from '@core/views/roleFilter'
import { threadCard, type PrGroupHeader } from '@core/views/threadCard'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { errorText } from '~/lib/errorText'
import {
  MENU_BAR_ACTION,
  MENU_BAR_OPENED,
  MENU_BAR_PANEL,
  MENU_BAR_READY,
  MENU_BAR_STATE,
  type MenuBarAction,
  type MenuBarState,
} from '~/platform/menuBar'
import { emitToWindow, listenTo, menuBarConfigure, openExternal, showMainWindow } from '~/platform/tauri'
import { useDrafts } from './useDrafts'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { whenReady } from './workspace/services'

const {
  inboxThreads,
  findThread,
  viewer,
  titleParser,
  repos,
  syncStates,
  reloading,
  folderCounts,
  stackOf,
  roleOf,
  prHeaderOf,
  openFromOutside,
  openInPrView,
  markRead,
  markUnread,
  markDone,
  reload,
  refreshIfStale,
  threadUrlFor,
} = useWorkspace()
const { showInMenuBar, folderViews, setFolderView, folderFilters, setFolderFilter } = usePreferences()
// Set by `useMenuBar`, so that importing this file doesn't start the drafts.
let draftStatuses: ReturnType<typeof useDrafts>['draftStatuses']

/** What went wrong with the panel's last action, for the panel to show. */
const error = ref<string | null>(null)

/** Everything the panel shows. */
const state = computed<MenuBarState>(() => {
  const inbox = inboxThreads.value
  const filter = folderFilters.value.inbox
  const views = filterByRole(inbox, filter, roleOf.value)
  const items = views.map(view =>
    threadCard(view, viewer.value?.login ?? '', titleParser.value, draftStatuses.value.get(view.thread.key)),
  )
  const headers: Record<string, PrGroupHeader> = {}
  for (const { pr } of views) {
    if (headers[pr.key]) continue
    const header = prHeaderOf(pr.key)
    if (header) headers[pr.key] = header
  }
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

const send = () => void emitToWindow(MENU_BAR_PANEL, MENU_BAR_STATE, state.value)

/** Does what the panel asked for. */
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
  const view = findThread(threadKey)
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

/** Answers the panel, keeps it up to date, and shows or hides the item. */
async function setup() {
  await listenTo<MenuBarAction>(MENU_BAR_ACTION, action => void runReportingError(action))
  // Before the panel can exist, so its first request can't be missed.
  await listenTo(MENU_BAR_READY, send)
  await listenTo(MENU_BAR_OPENED, refreshIfStale)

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
  ;({ draftStatuses } = useDrafts())
  whenReady(setup)
}
