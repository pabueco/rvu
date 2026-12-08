<script setup lang="ts">
const files = useFiles()

const emptyMessage = computed(() => {
  // The list says why, and how to set one.
  if (files.needsCheckout.value) return ''

  const loaded = files.shownFiles.value?.files
  if (!loaded || loaded.status === 'loading') return 'Loading…'
  return loaded.status === 'failed' ? '' : 'Select a file.'
})
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="File diff">
    <div v-if="!files.selectedFile.value" class="flex-1 flex items-center justify-center text-sm text-muted">
      {{ emptyMessage }}
    </div>

    <FilesFilePane v-else :file="files.selectedFile.value" />
  </section>
</template>
