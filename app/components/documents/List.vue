<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * The Documents folder's list: the markdown files opened in rvu, last opened first. The ones an agent changed since
 * they were sent come in a group before the rest.
 */
const { groups, openDocumentId, show, chooseAndOpen } = useDocuments()

const sections = computed(() => {
  const { changed, others } = groups.value
  const all = [
    { label: 'Changed since you sent', highlight: 'primary' as const, entries: changed },
    { label: 'Others', highlight: undefined, entries: others },
  ]
  return all.filter(section => section.entries.length > 0)
})
/** With nothing changed, there's nothing to tell the others from. */
const hasHeaders = computed(() => groups.value.changed.length > 0)

const pathDialogOpen = ref(false)

const openMenu: DropdownMenuItem[] = [
  { label: 'File…', icon: 'i-lucide-file', onSelect: () => void chooseAndOpen() },
  { label: 'Path…', icon: 'i-lucide-text-cursor-input', onSelect: () => (pathDialogOpen.value = true) },
]
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Documents">
    <ThreadsFolderHeader folder-id="documents" :count="0" :role-counts="null">
      <template #actions>
        <UDropdownMenu :items="openMenu" :content="{ align: 'end' }">
          <UButton
            label="Open"
            icon="i-lucide-folder-open"
            trailing-icon="i-lucide-chevron-down"
            variant="ghost"
            color="neutral"
          />
        </UDropdownMenu>
      </template>
    </ThreadsFolderHeader>
    <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
      <p v-if="sections.length === 0" class="px-2 py-6 text-center text-sm text-muted">
        Open a markdown file, or open one with rvu from Finder.
      </p>
      <div v-else class="space-y-3">
        <div v-for="section in sections" :key="section.label" class="space-y-0.5">
          <ThreadsSectionHeader
            v-if="hasHeaders"
            :label="section.label"
            :count="section.entries.length"
            :highlight="section.highlight"
          />
          <DocumentsRow
            v-for="entry in section.entries"
            :key="entry.id"
            :entry="entry"
            :selected="entry.id === openDocumentId"
            @click="show(entry.id)"
          />
        </div>
      </div>
    </div>
    <DocumentsOpenPathDialog v-model:open="pathDialogOpen" />
  </section>
</template>
