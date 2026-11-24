<script setup lang="ts">
import { isRunning, isUnread } from '@core/actions/run'
import { folderById } from '@core/views/folders'
import { listen } from '@tauri-apps/api/event'

useKeyboardShortcuts()
useDisplaySize()
const { checkForUpdates } = useUpdates()

const { selection, currentPr, prTab, reload, goBack, goForward, sidebarHidden, setSidebarHidden } = useWorkspace()
// Up here rather than in the sidebar, so they work while it's hidden.
const { settingsOpen, helpOpen, shortcutsOpen, addRepoOpen } = useAppDialogs()
const { currentPrRuns, panelVisible, setPanelCollapsed, inActionsFolder } = useActionRuns()
const { shown: stackShown } = useStacks()

/** For the button that brings the runs back: whether one is going, or is news. */
const hiddenRuns = computed(() => ({
  running: currentPrRuns.value.some(isRunning),
  unread: currentPrRuns.value.some(isUnread),
}))

let stopListening: (() => void)[] = []
onMounted(async () => {
  stopListening = await Promise.all([
    listen('menu-add-repo', () => {
      addRepoOpen.value = true
    }),
    listen('menu-reload', () => void reload()),
    listen('menu-check-updates', () => void checkForUpdates({ manual: true })),
    // The mouse's back and forward buttons, which only the native side can see.
    listen<'back' | 'forward'>('navigate', ({ payload }) => (payload === 'back' ? goBack() : goForward())),
  ])
})
onUnmounted(() => stopListening.forEach(stop => stop()))

const handle = 'before:transition-colors hover:before:bg-primary/40 active:before:bg-primary/60'
// The theme sizes panels to the viewport, which is too tall below the PR's header.
const root = 'min-h-0'
// Panes keep their chosen widths while there's room. When there isn't, as at a high
// zoom, they all give way in proportion, so the thread is never squeezed out.
const detailBasis = 'flex-[1_1_420px]'
const lanesBasis = 'flex-[1_1_800px]'

const headerSpansLanes = computed(() => selection.value.kind === 'pr' && currentPr.value !== null)
const list = computed(() => {
  if (selection.value.kind === 'folder') return folderById(selection.value.id).list
  return prTab.value === 'files' ? 'files' : 'threads'
})
</script>

<template>
  <div class="h-full flex flex-col min-h-0 border-t border-default">
    <PushPrompts />
    <UDashboardGroup class="relative flex-1 min-h-0" storage="local" storage-key="codecomms-panes" unit="px">
      <UDashboardPanel
        v-if="!sidebarHidden"
        id="folders"
        resizable
        :default-size="300"
        :min-size="220"
        :max-size="520"
        :ui="{ root: 'shrink', handle }"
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
        <!-- The Stack tab compares a stack's PRs side by side, so it takes both panes. -->
        <StacksTab v-if="stackShown" />
        <OverviewPage v-else-if="selection.kind === 'overview'" />
        <WorktreesPage v-else-if="selection.kind === 'worktrees'" />
        <div v-else class="flex-1 min-h-0 flex">
          <UDashboardPanel
            id="threads"
            resizable
            :default-size="380"
            :min-size="260"
            :max-size="680"
            :ui="{ root: [root, 'shrink'], handle }"
          >
            <ActionsRunList v-if="list === 'runs'" />
            <ThreadsDraftsList v-else-if="list === 'drafts'" />
            <FilesFileList v-else-if="list === 'files'" />
            <ThreadsThreadList v-else />
          </UDashboardPanel>
          <UDashboardPanel id="detail" :ui="{ root: [root, detailBasis] }">
            <ActionsRunDetail v-if="list === 'runs'" />
            <FilesFileDiff v-else-if="list === 'files'" />
            <DetailThreadDetail v-else />
          </UDashboardPanel>
        </div>
      </div>
      <ActionsRunPanel v-if="panelVisible" />
      <AppTooltip v-else-if="currentPrRuns.length && !inActionsFolder" shortcut="toggleRunPanel" side="left">
        <UButton
          :icon="hiddenRuns.running ? 'i-lucide-loader-circle' : 'i-lucide-panel-right-open'"
          variant="ghost"
          color="neutral"
          class="absolute bottom-2 right-2 z-10"
          :ui="{ leadingIcon: hiddenRuns.running ? 'animate-spin' : '' }"
          aria-label="Show the runs"
          @click="setPanelCollapsed(false)"
        >
          <template v-if="hiddenRuns.unread" #trailing>
            <UnreadDot />
          </template>
        </UButton>
      </AppTooltip>
    </UDashboardGroup>
    <CommandBar />
    <DetailAddLinkDialog />
    <SettingsDialog v-model:open="settingsOpen" />
    <!-- After Settings, which opens it, so it stacks on top. -->
    <SidebarActionEditDialog />
    <SidebarHelpDialog v-model:open="helpOpen" />
    <ShortcutsDialog v-model:open="shortcutsOpen" />
    <SidebarAddRepoDialog v-model:open="addRepoOpen" />
    <ActionsQuitDialog />
  </div>
</template>
