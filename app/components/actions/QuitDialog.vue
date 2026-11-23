<script setup lang="ts">
import { appQuit, onQuitRequested } from '~/platform/runs'

// Quitting stops every run, so with any going it asks first.
const running = ref(0)
const quitting = ref(false)

const open = computed({
  get: () => running.value > 0,
  set: value => {
    if (!value) running.value = 0
  },
})

let stopListening: (() => void) | null = null
onMounted(async () => {
  stopListening = await onQuitRequested(count => {
    running.value = count
  })
})
onUnmounted(() => stopListening?.())

async function quit() {
  quitting.value = true
  await appQuit()
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="running === 1 ? 'An action is still running' : `${running} actions are still running`"
    description="Quitting stops them."
  >
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" :disabled="quitting" @click="open = false" />
        <UButton label="Quit" color="error" :loading="quitting" autofocus @click="quit" />
      </div>
    </template>
  </UModal>
</template>
