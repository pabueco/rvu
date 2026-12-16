<script setup lang="ts">
import { folderById, type FolderId } from '@core/views/folders'
import { navHints } from '@core/views/navHints'
import { isLongWaiting } from '@core/views/threadViews'

const { sidebar, repos, selection, select, folderCounts, waitingThreads, yourMoves } = useWorkspace()
const { setSidebarHidden, checkouts } = usePreferences()
const { worktrees } = useWorktrees()
const { yourTurnCount } = useDocuments()
const { groups: worktreeGroups } = useWorktreesPage()
const { writtenDrafts } = useDrafts()
const { runningCount, unread } = useActionRuns()
const { openSettings, helpOpen, addRepoOpen } = useAppDialogs()
const now = useNow(60_000)

const inbox = folderById('inbox')
const waiting = folderById('waiting')
const drafts = folderById('drafts')
const documents = folderById('documents')
const actions = folderById('actions')

const isCurrent = (id: FolderId) => selection.value.kind === 'folder' && selection.value.id === id
const openFolder = (id: FolderId) => select({ kind: 'folder', id })

/** Waiting on others is no task; having waited two days or more is worth a nudge. */
const lateWaiting = computed(() => waitingThreads.value.filter(t => isLongWaiting(t, now.value)).length)
const afterPushDrafts = computed(() => writtenDrafts.value.filter(d => d.mode === 'after_push').length)

/** Only with a checkout is there anything to list. */
const hasCheckout = computed(() => Object.keys(checkouts.value).length > 0)
const worktreeCount = computed(() => Object.values(worktrees.value).flat().length)
const freeWorktrees = computed(() => worktreeGroups.value.find(g => g.id === 'free')?.rows.length ?? 0)
</script>

<template>
  <nav class="h-full min-h-0 flex flex-col" aria-label="Folders and pull requests">
    <div class="p-2 space-y-px border-b border-default">
      <AppTooltip :text="navHints.overview(yourMoves)" :shortcut="['goOverview']" side="right">
        <SidebarNavRow
          icon="i-lucide-layout-dashboard"
          label="Overview"
          :current="selection.kind === 'overview'"
          @select="select({ kind: 'overview' })"
        >
          <CountBadge v-if="yourMoves" :count="yourMoves" />
        </SidebarNavRow>
      </AppTooltip>
      <AppTooltip :text="navHints.inbox(folderCounts.inbox)" :shortcut="[inbox.shortcut]" side="right">
        <SidebarNavRow
          :icon="inbox.icon"
          :label="inbox.label"
          :current="isCurrent(inbox.id)"
          @select="openFolder(inbox.id)"
        >
          <UnreadDot v-if="unread.folders.has(inbox.id)" />
          <CountBadge v-if="folderCounts.inbox" :count="folderCounts.inbox" />
        </SidebarNavRow>
      </AppTooltip>
      <!-- Overview and Inbox are where the work is; the rest is checked now and then. -->
      <AppTooltip
        :text="navHints.waiting(folderCounts.waiting, lateWaiting)"
        :shortcut="[waiting.shortcut]"
        side="right"
      >
        <SidebarNavRow
          :icon="waiting.icon"
          :label="waiting.label"
          quiet
          :current="isCurrent(waiting.id)"
          @select="openFolder(waiting.id)"
        >
          <span v-if="lateWaiting" class="text-xs text-caution tabular-nums">{{ lateWaiting }}</span>
        </SidebarNavRow>
      </AppTooltip>
      <AppTooltip
        :text="navHints.drafts(writtenDrafts.length, afterPushDrafts)"
        :shortcut="[drafts.shortcut]"
        side="right"
      >
        <SidebarNavRow
          :icon="drafts.icon"
          :label="drafts.label"
          quiet
          :current="isCurrent(drafts.id)"
          @select="openFolder(drafts.id)"
        >
          <span v-if="writtenDrafts.length" class="flex items-center gap-0.5 text-xs text-muted tabular-nums">
            <UIcon v-if="afterPushDrafts" name="i-lucide-arrow-up" class="size-3" />
            {{ writtenDrafts.length }}
          </span>
        </SidebarNavRow>
      </AppTooltip>
      <USeparator class="my-1 px-2" />
      <AppTooltip :shortcut="['goActivity']" side="right">
        <SidebarNavRow
          icon="i-lucide-activity"
          label="Activity"
          quiet
          :current="selection.kind === 'activity'"
          @select="select({ kind: 'activity' })"
        />
      </AppTooltip>
      <AppTooltip :text="navHints.documents(yourTurnCount)" :shortcut="[documents.shortcut]" side="right">
        <SidebarNavRow
          :icon="documents.icon"
          :label="documents.label"
          quiet
          :current="isCurrent(documents.id) || selection.kind === 'document'"
          @select="openFolder(documents.id)"
        >
          <CountBadge v-if="yourTurnCount" :count="yourTurnCount" />
        </SidebarNavRow>
      </AppTooltip>
      <AppTooltip :text="navHints.actions(runningCount)" :shortcut="[actions.shortcut]" side="right">
        <SidebarNavRow
          :icon="actions.icon"
          :label="actions.label"
          quiet
          :current="isCurrent(actions.id)"
          :busy="runningCount > 0"
          @select="openFolder(actions.id)"
        >
          <UnreadDot v-if="unread.folders.has(actions.id)" />
        </SidebarNavRow>
      </AppTooltip>
      <AppTooltip
        v-if="hasCheckout"
        :text="navHints.worktrees(worktreeCount, freeWorktrees)"
        :shortcut="['goWorktrees']"
        side="right"
      >
        <SidebarNavRow
          icon="i-lucide-folders"
          label="Worktrees"
          quiet
          :current="selection.kind === 'worktrees'"
          @select="select({ kind: 'worktrees' })"
        >
          <span v-if="freeWorktrees" class="text-xs text-muted tabular-nums">{{ freeWorktrees }} free</span>
        </SidebarNavRow>
      </AppTooltip>
    </div>

    <!-- Scroll padding keeps a row that takes focus clear of a pinned section heading. -->
    <div class="flex-1 min-h-0 overflow-y-auto scroll-pt-8 px-2 pb-2">
      <div v-if="!repos.length" class="px-1 pt-3 space-y-2">
        <p class="text-sm text-muted">No repos yet. Add one from the File menu, or here.</p>
        <UButton label="Add repo…" variant="soft" @click="addRepoOpen = true" />
      </div>
      <SidebarRepoSection
        v-for="section in sidebar"
        :key="section.repo"
        :section="section"
        :named="sidebar.length > 1"
      />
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
