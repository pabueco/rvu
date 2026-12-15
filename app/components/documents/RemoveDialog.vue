<script setup lang="ts">
const { removeDocumentId } = useAppDialogs()
const { remove } = useDocuments()
const { unsentCount } = useDocumentComments()

const open = computed({
  get: () => removeDocumentId.value !== null,
  set: isOpen => {
    if (!isOpen) removeDocumentId.value = null
  },
})

/** Kept while the dialog closes, when there's no document to count for. */
const count = ref(0)
watch(
  removeDocumentId,
  id => {
    if (id) count.value = unsentCount(id)
  },
  { immediate: true },
)

const description = computed(
  () => `Its ${count.value === 1 ? 'unsent comment is' : `${count.value} unsent comments are`} deleted with it.`,
)

function confirm() {
  if (removeDocumentId.value) void remove(removeDocumentId.value)
  removeDocumentId.value = null
}
</script>

<template>
  <UModal v-model:open="open" title="Remove this document?" :description="description">
    <template #body>
      <div class="flex justify-end gap-2">
        <UButton label="Cancel" variant="ghost" color="neutral" @click="open = false" />
        <UButton label="Remove" color="error" @click="confirm" />
      </div>
    </template>
  </UModal>
</template>
