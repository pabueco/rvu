<script setup lang="ts">
import { isBusy } from '@core/actions/runState'
import { folderById } from '@core/views/folders'
import { listenTo } from '~/platform/tauri'

useKeyboardShortcuts()
useDisplaySize()
// Changes are sent from everywhere, and a failure needs a toast wherever the person is by then.
useChangeToasts()

const { selection, currentPr, selectedStack, prTab, stackTab, reload, goBack, goForward } = useWorkspace()
const { sidebarHidden, setSidebarHidden, setRunPanelCollapsed, agentSegment } = usePreferences()
// Up here rather than in the sidebar, so they work while it's hidden.
const { settingsOpen, helpOpen, shortcutsOpen, addRepoOpen } = useAppDialogs()
const { currentPrRuns, panelVisible, inActionsFolder, states, hasNews } = useActionRuns()
const { prsShown: stackPrsShown } = useStacks()
const { selectedQuestion } = useAgentQuestions()
const { selectedFinding } = useAgentFindings()
const { selectedPart, shownMap } = useAgentParts()
const { active: onboardingActive } = useOnboarding()
const { openDocumentId } = useDocuments()

/** For the button that brings the runs back: whether one is at work, or has news. */
const hiddenRuns = computed(() => ({
  busy: currentPrRuns.value.some(run => isBusy(run, states.value.get(run.id))),
  unread: currentPrRuns.value.some(hasNews),
}))

let stopListening: (() => void)[] = []
onMounted(async () => {
  stopListening = await Promise.all([
    listenTo('menu-add-repo', () => {
      // The setup panel is already the way to add repos.
      if (onboardingActive.value) return
      addRepoOpen.value = true
    }),
    listenTo('menu-reload', () => void reload()),
    // The mouse's back and forward buttons, which only the native side can see.
    listenTo<'back' | 'forward'>('navigate', direction => (direction === 'back' ? goBack() : goForward())),
  ])
})
onUnmounted(() => stopListening.forEach(stop => stop()))

// The theme sizes panels to the viewport, which is too tall below the PR's header.
const root = 'min-h-0'
// Panes keep their chosen widths while there's room. When there isn't, as at a high
// zoom, they all give way in proportion, so the thread is never squeezed out.
const detailBasis = 'flex-[1_1_420px]'
const lanesBasis = 'flex-[1_1_800px]'

const headerSpansLanes = computed(() => selection.value.kind === 'pr' && currentPr.value !== null)
const list = computed(() => {
  if (selection.value.kind === 'folder') return folderById(selection.value.id).list
  // Before the PR's tab, which stays as it was on the PR the page was opened from.
  if (selection.value.kind === 'stack') return stackTab.value === 'files' ? 'files' : 'threads'
  if (prTab.value === 'agent') return 'agent'
  return prTab.value === 'files' ? 'files' : 'threads'
})
</script>

<template>
  <div class="h-full flex flex-col min-h-0 border-t border-default">
    <PushPrompts />
    <UDashboardGroup class="relative flex-1 min-h-0" storage="local" storage-key="rvu-panes" unit="px">
      <UDashboardPanel
        v-if="!sidebarHidden"
        id="folders"
        resizable
        :default-size="300"
        :min-size="220"
        :max-size="520"
        :ui="{ root: 'shrink' }"
      >
        <SidebarAppSidebar />
      </UDashboardPanel>
      <AppTooltip v-else shortcut="toggleSidebar" side="right">
        <UButton
          icon="i-lucide-panel-left-open"
          variant="ghost"
          color="neutral"
          class="absolute bottom-2 left-2 z-10"
          aria-label="Show the sidebar"
          @click="setSidebarHidden(false)"
        />
      </AppTooltip>
      <div class="min-w-0 min-h-0 flex flex-col" :class="lanesBasis">
        <DetailPrHeader v-if="headerSpansLanes" />
        <StacksPageHeader v-else-if="selection.kind === 'stack' && selectedStack" />
        <!-- The PRs of a stack take both panes, to compare them side by side. -->
        <StacksPrsTab v-if="stackPrsShown" />
        <OverviewPage v-else-if="selection.kind === 'overview'" />
        <WorktreesPage v-else-if="selection.kind === 'worktrees'" />
        <ActivityPage v-else-if="selection.kind === 'activity'" />
        <DocumentsPage v-else-if="selection.kind === 'document'" :document-id="selection.id" />
        <div v-else class="flex-1 min-h-0 flex">
          <UDashboardPanel
            id="threads"
            resizable
            :default-size="380"
            :min-size="260"
            :max-size="680"
            :ui="{ root: [root, 'shrink'] }"
          >
            <ActionsRunList v-if="list === 'runs'" />
            <ThreadsDraftsList v-else-if="list === 'drafts'" />
            <DocumentsList v-else-if="list === 'documents'" />
            <FilesFileList v-else-if="list === 'files'" />
            <AgentListPane v-else-if="list === 'agent'" />
            <ThreadsThreadList v-else />
          </UDashboardPanel>
          <UDashboardPanel id="detail" :ui="{ root: [root, detailBasis] }">
            <ActionsRunDetail v-if="list === 'runs'" />
            <FilesFileDiff v-else-if="list === 'files'" />
            <template v-else-if="list === 'documents'">
              <!-- One per document, so each opens at its top. -->
              <DocumentsReader
                v-if="openDocumentId"
                :key="openDocumentId"
                :document-id="openDocumentId"
                :full="false"
              />
            </template>
            <template v-else-if="list === 'agent'">
              <template v-if="agentSegment === 'breakdown'">
                <AgentPart v-if="selectedPart && shownMap" :part="selectedPart" :review="shownMap" />
              </template>
              <template v-else-if="agentSegment === 'findings'">
                <AgentFinding v-if="selectedFinding" :finding="selectedFinding" />
              </template>
              <template v-else-if="agentSegment === 'questions'">
                <AgentQuestionDetail v-if="selectedQuestion" :conversation="selectedQuestion" />
              </template>
            </template>
            <DetailThreadDetail v-else />
          </UDashboardPanel>
        </div>
      </div>
      <ActionsRunPanel v-if="panelVisible" />
      <AppTooltip v-else-if="currentPrRuns.length && !inActionsFolder" shortcut="toggleRunPanel" side="left">
        <UButton
          :icon="hiddenRuns.busy ? 'i-lucide-loader-circle' : 'i-lucide-panel-right-open'"
          variant="ghost"
          color="neutral"
          class="absolute bottom-2 right-2 z-10"
          :ui="{ leadingIcon: hiddenRuns.busy ? 'animate-spin' : '' }"
          aria-label="Show the runs"
          @click="setRunPanelCollapsed(false)"
        >
          <template v-if="hiddenRuns.unread" #trailing>
            <UnreadDot />
          </template>
        </UButton>
      </AppTooltip>
      <FindBar class="absolute inset-x-0 bottom-4 z-20 mx-auto w-fit" />
    </UDashboardGroup>
    <CommandBar />
    <AddLinkDialog />
    <SettingsDialog v-model:open="settingsOpen" />
    <!-- After Settings, which opens it, so it stacks on top. -->
    <ActionsEditDialog />
    <AgentEditDialog />
    <AgentReviewTypeDialog />
    <HelpDialog v-model:open="helpOpen" />
    <ShortcutsDialog v-model:open="shortcutsOpen" />
    <OnboardingPanel v-if="onboardingActive" mode="setup" :open="true" />
    <OnboardingPanel v-else-if="addRepoOpen" v-model:open="addRepoOpen" mode="add" />
    <DetailDiscardReviewDialog />
    <DocumentsRemoveDialog />
  </div>
</template>
