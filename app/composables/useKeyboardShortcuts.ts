import { useHotkeys } from '@tanstack/vue-hotkeys'
import { canToggleResolved } from '@core/domain/types'
import type { RoleFilter } from '@core/views/roleFilter'
import { CONTENT_TEXT_SIZE, UI_ZOOM } from '~/displaySize'
import { SHORTCUTS, type ShortcutId } from '~/shortcuts'

/** What each shortcut does, for the keys themselves and for the command bar. */
export function useShortcutActions(): Record<ShortcutId, () => void> {
  const {
    selectedThread, currentPr, threads, setResolved, markDone, clearOverride, select, openThread, reload,
    replyPlacement, setReplyPlacement, splitPreview, setSplitPreview, sidebarHidden, setSidebarHidden, filterableFolder, setFolderFilter,
    uiZoom, setUiZoom, contentTextSize, setContentTextSize,
  } = useWorkspace()
  const navigation = useThreadNavigation()
  const actions = usePrActions()
  const { settingsOpen, shortcutsOpen, commandBarOpen } = useAppDialogs()
  const toast = useToast()

  /** Runs an action on the open thread, reporting failures instead of hiding them. */
  async function attempt(action: () => Promise<void>) {
    try {
      await action()
    }
    catch (e) {
      toast.add({ title: e instanceof Error ? e.message : String(e), color: 'error' })
    }
  }

  const filterBy = (filter: RoleFilter) => {
    if (filterableFolder.value) void setFolderFilter(filterableFolder.value, filter)
  }

  return {
    nextThread: () => navigation.step(1),
    previousThread: () => navigation.step(-1),
    nextNeedingYou: () => navigation.nextNeedingYou(),
    goInbox: () => select({ kind: 'folder', id: 'inbox' }),
    goWaiting: () => select({ kind: 'folder', id: 'waiting' }),
    goDrafts: () => select({ kind: 'folder', id: 'drafts' }),
    goMainThread: () => {
      const main = threads.value.find(t => t.pr.key === currentPr.value?.key && t.thread.kind === 'main')
      if (main) void openThread(main)
    },
    goPrView: actions.openPrView,
    filterAll: () => filterBy('all'),
    filterMine: () => filterBy('mine'),
    filterReviewing: () => filterBy('reviewing'),
    reply: () => {
      if (selectedThread.value) navigation.requestReplyFocus()
    },
    resolve: () => {
      const view = selectedThread.value
      if (!view) return
      if (canToggleResolved(view.thread)) {
        void attempt(() => setResolved(view, !view.thread.isResolved))
        return
      }
      // The main conversation and review summaries have no resolved state on GitHub.
      toast.add({
        title: 'This thread can’t be resolved on GitHub.',
        actions: [{ label: 'Mark done', onClick: () => void attempt(() => markDone(view)) }],
      })
    },
    reviewComment: () => void actions.startReview('comment'),
    reviewApprove: () => void actions.startReview('approve'),
    reviewRequestChanges: () => void actions.startReview('request_changes'),
    markDone: () => {
      const view = selectedThread.value
      if (view) void attempt(() => view.overridden ? clearOverride(view) : markDone(view))
    },
    toggleReplyPlacement: () => void setReplyPlacement(replyPlacement.value === 'right' ? 'bottom' : 'right'),
    toggleSplitPreview: () => void setSplitPreview(!splitPreview.value),
    openPr: actions.openPr,
    openThread: actions.openThread,
    openOnGitHub: actions.openOnGitHub,
    openInEditor: actions.openInEditor,
    copyBranch: () => void actions.copyBranch(),
    copyCheckout: () => void actions.copyCheckout(),
    copyPrLink: () => void actions.copyPrLink(),
    copyGitHubLink: () => void actions.copyGitHubLink(),
    copyTitle: () => void actions.copyTitle(),
    commandBar: () => { commandBarOpen.value = true },
    showShortcuts: () => { shortcutsOpen.value = true },
    openSettings: () => { settingsOpen.value = true },
    reload: () => void reload(),
    toggleSidebar: () => void setSidebarHidden(!sidebarHidden.value),
    zoomIn: () => void setUiZoom(uiZoom.value + UI_ZOOM.step),
    zoomOut: () => void setUiZoom(uiZoom.value - UI_ZOOM.step),
    zoomReset: () => void setUiZoom(UI_ZOOM.default),
    contentTextLarger: () => void setContentTextSize(contentTextSize.value + CONTENT_TEXT_SIZE.step),
    contentTextSmaller: () => void setContentTextSize(contentTextSize.value - CONTENT_TEXT_SIZE.step),
  }
}

/** The global shortcuts. They're off while typing, and `Esc` leaves the editor. */
export function useKeyboardShortcuts() {
  const handlers = useShortcutActions()

  // A key meant for an open dialog or menu shouldn't also act on what's behind it.
  const overlayOpen = () => Boolean(document.querySelector('[role="dialog"], [role="menu"]'))

  useHotkeys(SHORTCUTS.flatMap(({ id, keys, aliases = [] }) => [keys, ...aliases].map(hotkey => ({
    hotkey,
    callback: () => {
      if (!overlayOpen()) handlers[id]()
    },
  }))))
}
