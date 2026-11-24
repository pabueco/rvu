<script setup lang="ts">
import type { StopRunsRequest } from '~/composables/useAppDialogs'
import { appQuit, onQuitRequested } from '~/platform/runs'

// Quitting stops every run, and so does restarting into an update, so with any going
// both ask here first.
const { stopRunsRequest: request } = useAppDialogs()
const proceeding = ref(false)
/** Still shown while the dialog animates closed, after the request is gone. */
const shown = shallowRef<StopRunsRequest | null>(null)
watch(request, value => {
  if (value) shown.value = value
})

const open = computed({
  get: () => request.value !== null,
  set: value => {
    if (!value) request.value = null
  },
})

const copy = computed(() =>
  shown.value?.reason === 'update'
    ? { description: 'Installing the update restarts CodeComms, which stops them.', confirm: 'Install and Restart' }
    : { description: 'Quitting stops them.', confirm: 'Quit' },
)

let stopListening: (() => void) | null = null
onMounted(async () => {
  stopListening = await onQuitRequested(running => {
    request.value = { running, reason: 'quit', proceed: appQuit }
  })
})
onUnmounted(() => stopListening?.())

async function proceed() {
  if (!request.value) return
  proceeding.value = true
  try {
    await request.value.proceed()
  } finally {
    proceeding.value = false
    request.value = null
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="shown?.running === 1 ? 'An action is still running' : `${shown?.running} actions are still running`"
    :description="copy.description"
  >
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" :disabled="proceeding" @click="open = false" />
        <UButton :label="copy.confirm" color="error" :loading="proceeding" autofocus @click="proceed" />
      </div>
    </template>
  </UModal>
</template>
