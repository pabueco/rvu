<script setup lang="ts">
const { removeDocumentId } = useAppDialogs()
const { remove } = useDocuments()
const { removeWarningFor } = useDocumentComments()

const open = computed({
  get: () => removeDocumentId.value !== null,
  set: isOpen => {
    if (!isOpen) removeDocumentId.value = null
  },
})

/** Kept while the dialog closes, when there's no document to warn about. */
const warning = ref('')
watch(
  removeDocumentId,
  id => {
    if (id) warning.value = removeWarningFor(id) ?? ''
  },
  { immediate: true },
)

function confirm() {
  if (removeDocumentId.value) void remove(removeDocumentId.value)
  removeDocumentId.value = null
}
</script>

<template>
  <UModal v-model:open="open" title="Remove this document?" :description="warning">
    <template #body>
      <div class="flex justify-end gap-2">
        <UButton label="Cancel" variant="ghost" color="neutral" @click="open = false" />
        <UButton label="Remove" color="error" @click="confirm" />
      </div>
    </template>
  </UModal>
</template>
