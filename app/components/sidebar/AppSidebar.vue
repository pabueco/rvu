<script setup lang="ts">
import { isRunning } from '@core/actions/run'
import { FOLDERS } from '@core/views/folders'
import { isYourMove } from '@core/domain/stackTurn'
import { groupByTurn } from '@core/views/overview'

const { sidebar, repos, selection, select, folderCounts, setSidebarHidden, overviewItems, checkouts } = useWorkspace()
const { worktrees } = useWorktrees()
const { writtenDrafts } = useDrafts()
const { runs, unread } = useActionRuns()
const counts = computed(() => ({
  ...folderCounts.value,
  drafts: writtenDrafts.value.length,
  actions: runs.value.filter(isRunning).length,
}))

const { openSettings, helpOpen, addRepoOpen } = useAppDialogs()

const isCurrent = (id: string) => selection.value.kind === 'folder' && selection.value.id === id

/** Stacks and PRs in every repo where it's the viewer's move, merging included. */
const yourMoves = computed(() => groupByTurn([...overviewItems.value.values()].flat(), 'activity')
  .filter(g => isYourMove(g.turn))
  .reduce((count, g) => count + g.items.length, 0))

/** Only with a checkout is there anything to list. */
const hasCheckout = computed(() => Object.keys(checkouts.value).length > 0)
const worktreeCount = computed(() => Object.values(worktrees.value).flat().length)
</script>

<template>
  <nav class="h-full min-h-0 flex flex-col" aria-label="Folders and pull requests">
    <div class="p-2 space-y-px border-b border-default">
      <AppTooltip v-for="folder in FOLDERS" :key="folder.id" :shortcut="folder.shortcut" side="right">
        <SidebarNavRow
          :icon="folder.icon"
          :label="folder.label"
          :current="isCurrent(folder.id)"
          @select="select({ kind: 'folder', id: folder.id })"
        >
          <UnreadDot v-if="unread.folders.has(folder.id)" />
          <span v-if="counts[folder.id]" class="text-xs text-muted tabular-nums">{{ counts[folder.id] }}</span>
        </SidebarNavRow>
      </AppTooltip>
      <AppTooltip shortcut="goOverview" side="right">
        <SidebarNavRow
          icon="i-lucide-layout-dashboard"
          label="Overview"
          :current="selection.kind === 'overview'"
          @select="select({ kind: 'overview' })"
        >
          <SidebarCountBadge v-if="yourMoves" :count="yourMoves" />
        </SidebarNavRow>
      </AppTooltip>
      <AppTooltip v-if="hasCheckout" shortcut="goWorktrees" side="right">
        <SidebarNavRow
          icon="i-lucide-folders"
          label="Worktrees"
          :current="selection.kind === 'worktrees'"
          @select="select({ kind: 'worktrees' })"
        >
          <span v-if="worktreeCount" class="text-xs text-muted tabular-nums">{{ worktreeCount }}</span>
        </SidebarNavRow>
      </AppTooltip>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
      <div v-if="!repos.length" class="px-1 pt-3 space-y-2">
        <p class="text-xs text-muted">
          No repos yet. Add one from the File menu, or here.
        </p>
        <UButton label="Add repo…" variant="soft" @click="addRepoOpen = true" />
      </div>
      <SidebarRepoSection v-for="section in sidebar" :key="section.repo" :section="section" />
    </div>

    <!-- Wraps only when it must. Reversed, so the buttons go on top and the status stays at the bottom. -->
    <div class="p-2 flex flex-wrap-reverse items-center gap-1 border-t border-default">
      <div class="flex-1 basis-32 min-w-0">
        <SidebarSyncStatus />
      </div>
      <div class="ms-auto flex items-center">
        <AppTooltip shortcut="toggleSidebar">
          <UButton
            icon="i-lucide-panel-left-close"
            variant="ghost"
            color="neutral"
            aria-label="Hide the sidebar"
            @click="setSidebarHidden(true)"
          />
        </AppTooltip>
        <SidebarDisplaySize />
        <AppTooltip text="Help">
          <UButton
            icon="i-lucide-circle-help"
            variant="ghost"
            color="neutral"
            aria-label="Help"
            @click="helpOpen = true"
          />
        </AppTooltip>
        <AppTooltip shortcut="openSettings">
          <UButton
            icon="i-lucide-settings"
            variant="ghost"
            color="neutral"
            aria-label="Settings"
            @click="openSettings()"
          />
        </AppTooltip>
      </div>
    </div>
  </nav>
</template>
