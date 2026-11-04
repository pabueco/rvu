<script setup lang="ts">
import { listen } from '@tauri-apps/api/event'

const { sidebar, repos, selection, select, folderCounts, reload } = useWorkspace()
const { drafts } = useDrafts()
const counts = computed(() => ({
  ...folderCounts.value,
  drafts: [...drafts.value.values()].filter(d => d.body.trim()).length,
}))

const folders = [
  { id: 'inbox', label: 'Inbox', icon: 'i-lucide-inbox', shortcut: 'goInbox' },
  { id: 'waiting', label: 'Waiting', icon: 'i-lucide-hourglass', shortcut: 'goWaiting' },
  { id: 'drafts', label: 'Drafts', icon: 'i-lucide-file-pen-line', shortcut: 'goDrafts' },
] as const

const { settingsOpen, helpOpen, shortcutsOpen } = useAppDialogs()
const addRepoOpen = ref(false)

let stopListening: (() => void)[] = []
onMounted(async () => {
  stopListening = await Promise.all([
    listen('menu-add-repo', () => { addRepoOpen.value = true }),
    listen('menu-reload', () => void reload()),
  ])
})
onUnmounted(() => stopListening.forEach(stop => stop()))

const isCurrent = (id: string) => selection.value.kind === 'folder' && selection.value.id === id
</script>

<template>
  <nav class="h-full min-h-0 flex flex-col" aria-label="Folders and pull requests">
    <div class="p-2 space-y-px border-b border-default">
      <AppTooltip v-for="folder in folders" :key="folder.id" :shortcut="folder.shortcut" side="right">
        <button
          type="button"
          class="w-full flex items-center gap-2 rounded px-2 py-1 text-[13px] hover:bg-elevated"
          :class="isCurrent(folder.id) ? 'bg-accented text-highlighted' : 'text-default'"
          :aria-current="isCurrent(folder.id) ? 'page' : undefined"
          @click="select({ kind: 'folder', id: folder.id })"
        >
          <UIcon :name="folder.icon" class="size-4 text-muted" />
          <span class="flex-1 text-left">{{ folder.label }}</span>
          <span v-if="counts[folder.id]" class="text-xs text-muted tabular-nums">{{ counts[folder.id] }}</span>
        </button>
      </AppTooltip>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
      <div v-if="!repos.length" class="px-1 pt-3 space-y-2">
        <p class="text-xs text-muted">
          No repos yet. Add one from the File menu, or here.
        </p>
        <UButton label="Add repo…" size="xs" variant="soft" @click="addRepoOpen = true" />
      </div>
      <SidebarRepoSection v-for="section in sidebar" :key="section.repo" :section="section" />
    </div>

    <div class="p-2 space-y-1.5 border-t border-default">
      <div class="flex items-center gap-1">
        <div class="flex-1 min-w-0">
          <SidebarSyncStatus />
        </div>
        <AppTooltip text="Help">
          <UButton
            icon="i-lucide-circle-help"
            size="xs"
            variant="ghost"
            color="neutral"
            aria-label="Help"
            @click="helpOpen = true"
          />
        </AppTooltip>
        <AppTooltip shortcut="openSettings">
          <UButton
            icon="i-lucide-settings"
            size="xs"
            variant="ghost"
            color="neutral"
            aria-label="Settings"
            @click="settingsOpen = true"
          />
        </AppTooltip>
      </div>
      <SidebarSettingsDialog v-model:open="settingsOpen" />
      <SidebarHelpDialog v-model:open="helpOpen" />
      <ShortcutsDialog v-model:open="shortcutsOpen" />
      <SidebarAddRepoDialog v-model:open="addRepoOpen" />
    </div>
  </nav>
</template>
