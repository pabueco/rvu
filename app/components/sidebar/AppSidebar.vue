<script setup lang="ts">
const { sidebar, repos } = useWorkspace()

const folders = [
  { key: 'inbox', label: 'Inbox', icon: 'i-lucide-inbox' },
  { key: 'waiting', label: 'Waiting', icon: 'i-lucide-hourglass' },
  { key: 'drafts', label: 'Drafts', icon: 'i-lucide-file-pen-line' },
]
</script>

<template>
  <nav class="h-full min-h-0 flex flex-col" aria-label="Folders and pull requests">
    <div class="p-2 space-y-px border-b border-default">
      <button
        v-for="folder in folders"
        :key="folder.key"
        type="button"
        class="w-full flex items-center gap-2 rounded px-2 py-1 text-[13px] text-default hover:bg-elevated"
      >
        <UIcon :name="folder.icon" class="size-4 text-muted" />
        <span class="flex-1 text-left">{{ folder.label }}</span>
      </button>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
      <p v-if="!repos.length" class="px-1 pt-3 text-xs text-muted">
        Add a repo below to get started.
      </p>
      <SidebarRepoSection v-for="section in sidebar" :key="section.repo" :section="section" />
    </div>

    <div class="p-2 space-y-1.5 border-t border-default">
      <SidebarAddRepo />
      <SidebarSyncStatus />
    </div>
  </nav>
</template>
