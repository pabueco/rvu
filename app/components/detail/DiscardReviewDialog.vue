<script setup lang="ts">
const commands = usePrCommands()
const { discardReviewOpen } = useAppDialogs()

const count = computed(() => commands.pendingReview.value?.comments.length ?? 0)

const discarding = ref(false)
async function discard() {
  discarding.value = true
  await commands.discardPendingReview()
  discarding.value = false
  discardReviewOpen.value = false
}
</script>

<template>
  <UModal
    v-model:open="discardReviewOpen"
    title="Discard your pending review?"
    :description="`Its ${count === 1 ? 'comment is' : `${count} comments are`} deleted from GitHub. This can’t be undone.`"
  >
    <template #body>
      <div class="flex justify-end gap-2">
        <UButton
          label="Cancel"
          variant="ghost"
          color="neutral"
          :disabled="discarding"
          @click="discardReviewOpen = false"
        />
        <UButton label="Discard" color="error" :loading="discarding" @click="discard" />
      </div>
    </template>
  </UModal>
</template>
