import { useHotkeys, type UseHotkeyDefinition } from '@tanstack/vue-hotkeys'
import { sectionOf, type Finding } from '@core/agents/findings'
import { canToggleResolved } from '@core/domain/types'
import { isPage, isStackTab, type AgentSegment, type PrTab } from '@core/views/selection'
import type { RoleFilter } from '@core/views/roleFilter'
import { CONTENT_TEXT_SIZE, UI_ZOOM } from '~/lib/displaySize'
import { SHORTCUTS, type ShortcutId } from '~/lib/shortcuts'
import { useActivityPage } from './useActivityPage'
import { useAgentFindings } from './useAgentFindings'
import { useAgentParts } from './useAgentParts'
import { useAgentQuestions } from './useAgentQuestions'
import { useAppDialogs } from './useAppDialogs'
import { useAttempt } from './useAttempt'
import { useDocumentComments } from './useDocumentComments'
import { useDocuments } from './useDocuments'
import { useFind } from './useFind'
import { usePrCommands } from './usePrCommands'
import { usePreferences } from './usePreferences'
import { useFiles } from './useFiles'
import { usePrSelection } from './usePrSelection'
import { useStacks } from './useStacks'
import { useThreadAndFileOnScreen } from './useThreadAndFileOnScreen'
import { useThreadNavigation } from './useThreadNavigation'
import { useWorkspace } from './useWorkspace'
import { useWorktreesPage } from './useWorktreesPage'
import { canMarkDone } from './workspace/threadActions'

/** What each shortcut does, for the keys themselves and for the command bar. */
export function useShortcutActions(): Record<ShortcutId, () => void> {
  const {
    selectedThread,
    currentPr,
    currentStack,
    mainThread,
    select,
    openThread,
    goBack,
    goForward,
    reload,
    prTab,
    stackTab,
    selection,
    filterableFolder,
  } = useWorkspace()
  const {
    replyPlacement,
    setReplyPlacement,
    splitPreview,
    setSplitPreview,
    sidebarHidden,
    setSidebarHidden,
    setFolderFilter,
    setOverviewFilter,
    setActivityFilter,
    uiZoom,
    setUiZoom,
    contentTextSize,
    setContentTextSize,
    documentReading,
    setDocumentReading,
    documentMarksHidden,
    setDocumentMarksHidden,
    runPanelCollapsed,
    setRunPanelCollapsed,
    agentSegment,
  } = usePreferences()
  const navigation = useThreadNavigation()
  const files = useFiles()
  const questions = useAgentQuestions()
  const findings = useAgentFindings()
  const parts = useAgentParts()
  const onScreen = useThreadAndFileOnScreen()
  const stacks = useStacks()
  const worktreesPage = useWorktreesPage()
  const activityPage = useActivityPage()
  const documents = useDocuments()
  const documentComments = useDocumentComments()
  const commands = usePrCommands()
  const stackCommands = useStackCommands()
  const prSelection = usePrSelection()
  const { openSettings, shortcutsOpen, commandBarOpen, addRepoOpen } = useAppDialogs()
  const { openFind } = useFind()
  const toast = useToast()
  const attempt = useAttempt()

  /** On a stack page, keys with a stack meaning act on the stack, even with a member's thread open. */
  const forStackOr = (onStack: () => unknown, onPr: () => unknown) => () => {
    if (selection.value.kind === 'stack') void onStack()
    else void onPr()
  }

  /** From a smart folder, brings up the open thread's PR in PR view. Says whether a PR is on its own page now. */
  function ensurePrView(): boolean {
    if (isPage(selection.value)) return false
    if (selection.value.kind === 'folder') {
      if (!selectedThread.value) return false
      commands.openPrView()
    }
    return true
  }

  /** A stack page has Conversation and Files tabs too, so G C and G F work there. It has no Agent tab. */
  function showTab(tab: PrTab) {
    if (selection.value.kind === 'stack') {
      if (isStackTab(tab)) stackTab.value = tab
      return
    }
    if (ensurePrView()) prTab.value = tab
  }

  /** On a stack page, shows its PRs. Elsewhere opens the stack of the PR on screen, if it has one. */
  function goStack() {
    if (selection.value.kind === 'stack') {
      stackTab.value = 'prs'
      return
    }
    if (currentPr.value && currentStack.value) stacks.page.openFrom(currentPr.value.key)
  }

  /** The finding Agent › Findings shows, which A, D, R R and C A decide on. */
  function findingOnScreen() {
    const onFindings = selection.value.kind === 'pr' && prTab.value === 'agent' && agentSegment.value === 'findings'
    return onFindings ? findings.selectedFinding.value : null
  }

  // An addressed finding stays in Addressed whatever is decided, and its footer offers no decision.
  const decidable = (finding: Finding) => sectionOf(finding) !== 'addressed'

  const agentSteps: Record<AgentSegment, (direction: 1 | -1) => void> = {
    breakdown: parts.step,
    findings: findings.step,
    questions: questions.step,
  }

  const inDocumentsFolder = () => selection.value.kind === 'folder' && selection.value.id === 'documents'

  /** The list in front of the viewer, which `j`, `k` and `n` move through. */
  function listOnScreen(): { step: (direction: 1 | -1) => void; next: () => void } {
    if (stacks.prsShown.value) return { step: stacks.page.step, next: stacks.page.nextYours }
    if (files.shown.value) return { step: files.step, next: files.selectNextUnseen }
    if (selection.value.kind === 'overview') return { step: stacks.overview.step, next: stacks.overview.nextYours }
    // Nothing there needs the viewer, so `n` has nothing to go to.
    if (selection.value.kind === 'worktrees') return { step: worktreesPage.step, next: () => {} }
    if (selection.value.kind === 'activity') return { step: activityPage.step, next: () => {} }
    if (selection.value.kind === 'document' || inDocumentsFolder()) return { step: documents.step, next: () => {} }
    if (selection.value.kind === 'pr' && prTab.value === 'agent') {
      return { step: agentSteps[agentSegment.value], next: () => {} }
    }
    if (selection.value.kind === 'folder' && selection.value.id === 'drafts')
      return { step: navigation.stepDraft, next: navigation.nextNeedingYou }
    if (selection.value.kind === 'folder' && selection.value.id === 'actions')
      return { step: navigation.stepRun, next: navigation.nextUnreadRun }
    return { step: navigation.step, next: navigation.nextNeedingYou }
  }

  /** With a document shown, its text alone, starting from the size it shows, which may be the threads'. */
  function changeTextSize(direction: 1 | -1) {
    const change = direction * CONTENT_TEXT_SIZE.step
    if (!documents.shownDocumentId.value) {
      void setContentTextSize(contentTextSize.value + change)
      return
    }
    const shown = documentReading.value.textSize ?? contentTextSize.value
    void setDocumentReading({ textSize: shown + change })
  }

  // Following one PR or stack hides Activity's role filter, since one PR has one role.
  const filterBy = (filter: RoleFilter) => {
    if (selection.value.kind === 'overview') void setOverviewFilter(filter)
    else if (selection.value.kind === 'activity' && !selection.value.follow) void setActivityFilter(filter)
    else if (filterableFolder.value) void setFolderFilter(filterableFolder.value, filter)
  }

  return {
    nextThread: () => listOnScreen().step(1),
    previousThread: () => listOnScreen().step(-1),
    nextNeedingYou: () => listOnScreen().next(),
    goBack,
    goForward,
    goInbox: () => select({ kind: 'folder', id: 'inbox' }),
    goWaiting: () => select({ kind: 'folder', id: 'waiting' }),
    goActivity: () => select({ kind: 'activity' }),
    goDrafts: () => select({ kind: 'folder', id: 'drafts' }),
    goDocuments: () => select({ kind: 'folder', id: 'documents' }),
    goActions: () => select({ kind: 'folder', id: 'actions' }),
    goOverview: () => select({ kind: 'overview' }),
    goWorktrees: () => select({ kind: 'worktrees' }),
    openHighlighted: () => {
      if (stacks.prsShown.value) stacks.page.openHighlighted(prSelection)
      if (selection.value.kind === 'overview') stacks.overview.openHighlighted(prSelection)
      if (selection.value.kind === 'worktrees') worktreesPage.openHighlighted()
      if (selection.value.kind === 'activity') activityPage.openHighlighted()
      const pickedDocument = documents.openDocumentId.value
      if (inDocumentsFolder() && pickedDocument) select({ kind: 'document', id: pickedDocument })
    },
    goMainThread: () => {
      if (mainThread.value) void openThread(mainThread.value)
    },
    goPrView: commands.openPrView,
    goConversation: () => showTab('conversation'),
    goFiles: () => showTab('files'),
    goAgent: () => showTab('agent'),
    goStack,
    stackUp: () => stacks.stepPr('up'),
    stackDown: () => stacks.stepPr('down'),
    toggleSelecting: () => {
      if (prSelection.canSelect.value) prSelection.setSelecting(!prSelection.selecting.value)
    },
    toggleSeen: () => {
      const file = onScreen.file.value
      // Only the Files tab reads through a list.
      if (file && files.seenOf(file) !== null)
        void attempt(() => files.toggleSeen(file, { advance: files.shown.value }))
    },
    toggleWholeFile: () => {
      const file = onScreen.file.value
      if (file) files.toggleWhole(file.path)
    },
    filterAll: () => filterBy('all'),
    filterMine: () => filterBy('mine'),
    filterReviewing: () => filterBy('reviewing'),
    reply: () => {
      const finding = findingOnScreen()
      if (finding) {
        // The viewer's own PR has nobody to comment to.
        if (!commands.isMine.value && decidable(finding)) void attempt(() => findings.toggleComment(finding))
        return
      }
      if (onScreen.thread.value) navigation.requestReplyFocus()
    },
    resolve: () => {
      const view = onScreen.thread.value
      if (!view) return
      if (canToggleResolved(view.thread)) {
        void attempt(() => navigation.toggleResolved(view))
        return
      }
      // The main conversation and review summaries have no resolved state on GitHub.
      toast.add({
        title: 'This thread can’t be resolved on GitHub.',
        actions: canMarkDone(view)
          ? [{ label: 'Mark done', onClick: () => void attempt(() => navigation.markDone(view)) }]
          : [],
      })
    },
    reviewComment: () => void commands.startReview('comment'),
    reviewApprove: () => void commands.startReview('approve'),
    reviewRequestChanges: () => void commands.startReview('request_changes'),
    editTitle: forStackOr(stackCommands.editName, commands.editTitle),
    editDescription: () => void commands.editDescription(),
    markDone: () => {
      const finding = findingOnScreen()
      if (finding) {
        if (decidable(finding)) void attempt(() => findings.toggleDismiss(finding))
        return
      }
      const view = onScreen.thread.value
      if (view) void attempt(() => navigation.toggleDone(view))
    },
    agree: () => {
      const finding = findingOnScreen()
      if (finding && decidable(finding)) void attempt(() => findings.toggleAgree(finding))
    },
    toggleReplyPlacement: () => void setReplyPlacement(replyPlacement.value === 'right' ? 'bottom' : 'right'),
    toggleSplitPreview: () => void setSplitPreview(!splitPreview.value),
    toggleDocumentMarks: () => {
      if (documents.shownDocumentId.value) void setDocumentMarksHidden(!documentMarksHidden.value)
    },
    openPr: commands.openPr,
    openThread: commands.openThread,
    openOnGitHub: commands.openOnGitHub,
    openInEditor: () => {
      if (documents.shownDocumentId.value) void documents.openInEditor()
      else commands.openInEditor()
    },
    openWorktree: commands.openWorktree,
    copyBranch: () => void commands.copyBranch(),
    copyCheckout: forStackOr(stackCommands.copyCheckout, commands.copyCheckout),
    copyLocalCheckout: forStackOr(stackCommands.copyLocalCheckout, commands.copyLocalCheckout),
    copyPrLink: () => void commands.copyPrLink(),
    copyGitHubLink: () => void commands.copyGitHubLink(),
    copyPrId: () => void commands.copyPrId(),
    copyTitle: forStackOr(stackCommands.copyName, commands.copyTitle),
    copyForAgent: () => {
      if (documents.shownDocumentId.value) {
        void documentComments.copyForAgent(documents.shownDocumentId.value)
        return
      }
      const finding = findingOnScreen()
      if (finding) void attempt(() => findings.copyForAgent(finding))
      else commands.copyForAgent()
    },
    commandBar: () => {
      commandBarOpen.value = true
    },
    find: openFind,
    showShortcuts: () => {
      shortcutsOpen.value = true
    },
    openSettings: () => openSettings(),
    reload: () => void reload(),
    addRepo: () => {
      addRepoOpen.value = true
    },
    refreshPr: forStackOr(stackCommands.refresh, commands.refresh),
    toggleSidebar: () => void setSidebarHidden(!sidebarHidden.value),
    toggleRunPanel: () => void setRunPanelCollapsed(!runPanelCollapsed.value),
    zoomIn: () => void setUiZoom(uiZoom.value + UI_ZOOM.step),
    zoomOut: () => void setUiZoom(uiZoom.value - UI_ZOOM.step),
    zoomReset: () => void setUiZoom(UI_ZOOM.default),
    contentTextLarger: () => changeTextSize(1),
    contentTextSmaller: () => changeTextSize(-1),
  }
}

/** The global shortcuts. They're off while typing and in a terminal, and `Esc` leaves the editor. */
export function useKeyboardShortcuts() {
  const handlers = useShortcutActions()

  // A key meant for an open dialog or menu shouldn't also act on what's behind it.
  // Every popover has the dialog role, also one that only offers something for a selection.
  const overlayOpen = () =>
    Boolean(document.querySelector('[role="dialog"]:not([data-keeps-shortcuts]), [role="menu"]'))
  // Every key in a terminal is the program's. Cmd combos would otherwise get through,
  // since only single keys are left to a focused text field, which xterm's input is.
  const inTerminal = () => Boolean(document.activeElement?.closest('.xterm'))
  // Clicking into a thread or diff focuses it, and there the arrow keys scroll it.
  const inScrollPane = () => Boolean(document.activeElement?.closest('[data-arrow-scroll]'))

  const shortcuts: UseHotkeyDefinition[] = SHORTCUTS.flatMap(({ id, keys, aliases = [], ignoreInputs }) =>
    [keys, ...aliases].map(hotkey => ({
      hotkey,
      callback: () => {
        if (!overlayOpen() && !inTerminal()) handlers[id]()
      },
      options: { ignoreInputs: ignoreInputs ?? 'auto' },
    })),
  )
  // Taken only when they act, so everywhere else they still scroll as usual.
  const arrowKeys: UseHotkeyDefinition[] = SHORTCUTS.flatMap(({ id, arrowKey }) =>
    arrowKey
      ? [
          {
            hotkey: arrowKey,
            callback: (event: KeyboardEvent) => {
              if (overlayOpen() || inTerminal() || inScrollPane()) return
              event.preventDefault()
              handlers[id]()
            },
            options: { preventDefault: false },
          },
        ]
      : [],
  )

  useHotkeys([...shortcuts, ...arrowKeys])
}
