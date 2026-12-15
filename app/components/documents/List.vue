<script setup lang="ts">
/** The Documents folder's list: the markdown files opened in rvu, last opened first. */
const { documents, openDocumentId, show, chooseAndOpen } = useDocuments()
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Documents">
    <ThreadsFolderHeader folder-id="documents" :count="0" :role-counts="null">
      <template #actions>
        <UButton label="Open…" icon="i-lucide-folder-open" variant="ghost" color="neutral" @click="chooseAndOpen" />
      </template>
    </ThreadsFolderHeader>
    <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
      <p v-if="!documents.length" class="px-2 py-6 text-center text-sm text-muted">
        Open a markdown file, or open one with rvu from Finder.
      </p>
      <div v-else class="space-y-0.5">
        <DocumentsRow
          v-for="entry in documents"
          :key="entry.id"
          :entry="entry"
          :selected="entry.id === openDocumentId"
          @click="show(entry.id)"
        />
      </div>
    </div>
  </section>
</template>
