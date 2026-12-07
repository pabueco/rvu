<script setup lang="ts">
const { selectedThread, selection, currentPr, prLoad, openedAt } = useWorkspace()

/**
 * The message to light up, a new one on every opening. Only an opening while the thread
 * shows lights one up, not coming back to it, such as from the Files tab.
 */
const highlight = shallowRef<{ messageId: string } | null>(null)
watch(
  openedAt,
  ({ messageId }) => {
    highlight.value = messageId ? { messageId } : null
  },
  { flush: 'post' },
)

const emptyMessage = computed(() => {
  const pr = currentPr.value
  if (pr?.status === 'closed') return pr.merged ? 'This PR was merged.' : 'This PR was closed.'
  if (selection.value.kind === 'pr' && prLoad.value[selection.value.prKey] === 'loading') return 'Loading…'
  return 'Select a thread.'
})
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Thread detail">
    <DetailPrHeader v-if="selection.kind === 'folder' && selectedThread" />

    <div v-if="!selectedThread" class="flex-1 flex items-center justify-center text-sm text-muted">
      {{ emptyMessage }}
    </div>

    <DetailThreadPane v-else :view="selectedThread" :highlight="highlight" />
  </section>
</template>
