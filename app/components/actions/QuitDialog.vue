<script setup lang="ts">
import type { StopRunsRequest } from '~/composables/useAppDialogs'
import { errorText } from '~/lib/errorText'
import { appQuit, onQuitRequested } from '~/platform/tauri'

// Quitting stops every run, and so does restarting into an update, so with any going
// both ask here first.
const { stopRunsRequest: request } = useAppDialogs()
const toast = useToast()
const proceeding = ref(false)
/** Still shown while the dialog animates closed, after the request is gone. */
const shown = shallowRef<StopRunsRequest | null>(null)
watch(request, value => {
  if (value) shown.value = value
})

const open = computed({
  get: () => request.value !== null,
  set: value => {
    if (value) return
    request.value?.onCancel?.()
    request.value = null
  },
})

const copy = computed(() =>
  shown.value?.reason === 'update'
    ? { description: 'Installing the update restarts rvu, which stops them.', confirm: 'Install and Restart' }
    : { description: 'Quitting stops them.', confirm: 'Quit' },
)

// Quitting counts agents' runs too, so the title names both.
const title = computed(() =>
  shown.value?.running === 1
    ? 'An action or agent is still running'
    : `${shown.value?.running} actions and agents are still running`,
)

let stopListening: (() => void) | null = null
onMounted(async () => {
  stopListening = await onQuitRequested(running => {
    // An update waiting here gets its chance to be offered again.
    request.value?.onCancel?.()
    request.value = { running, reason: 'quit', proceed: appQuit }
  })
})
onUnmounted(() => stopListening?.())

async function proceed() {
  const confirmed = request.value
  if (!confirmed) return
  // An update shows its download in a toast, so the dialog gets out of the way. Quitting
  // keeps it up, spinning, until the app is gone.
  if (confirmed.reason === 'update') {
    request.value = null
    void confirmed.proceed()
    return
  }
  proceeding.value = true
  try {
    await confirmed.proceed()
  } catch (e) {
    proceeding.value = false
    request.value = null
    toast.add({ title: errorText(e), color: 'error' })
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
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
