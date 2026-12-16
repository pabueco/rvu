<script setup lang="ts">
import { folderById } from '@core/views/folders'
import type { PageCrumb } from '../PageBar.vue'

/** A document in full view, across both panes: the reader under a bar that leads back to the Documents folder. */
const props = defineProps<{ documentId: string }>()

const { select } = useWorkspace()
const { documents, shortPathOf } = useDocuments()
const copy = useCopy()

const crumbs = computed<PageCrumb[]>(() => {
  const folder = folderById('documents')
  const back = {
    label: folder.label,
    icon: folder.icon,
    onClick: () => select({ kind: 'folder', id: folder.id }),
  }

  const entry = documents.value.find(doc => doc.id === props.documentId)
  if (!entry) return [back]

  return [back, { file: { path: shortPathOf(entry.path), copy: () => void copy(entry.path, 'path') } }]
})
</script>

<template>
  <!-- One per document, so each opens at its top. -->
  <DocumentsReader :key="documentId" :document-id="documentId" full class="flex-1">
    <template #bar="{ menu, changes }">
      <PageBar :items="crumbs" :menu="menu">
        <DocumentsBarActions :document-id="documentId" :changes="changes" full />
      </PageBar>
    </template>
  </DocumentsReader>
</template>
