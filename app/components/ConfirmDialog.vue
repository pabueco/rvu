<script setup lang="ts">
import type { ConfirmRequest } from '~/composables/useAppDialogs'
import { keepMovedFocus } from '~/lib/keepMovedFocus'

// The app's one yes-or-no question, which `confirm` in `useAppDialogs` asks.
const { confirmRequest: request } = useAppDialogs()

/** Still shown while the dialog animates closed, after the request is gone. */
const shown = shallowRef<ConfirmRequest | null>(null)
watch(
  request,
  value => {
    if (value) shown.value = value
  },
  { immediate: true },
)

const open = computed({
  get: () => request.value !== null,
  set: isOpen => {
    if (!isOpen) request.value?.answer(false)
  },
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="shown?.title"
    :description="shown?.description"
    :content="{ onCloseAutoFocus: keepMovedFocus }"
  >
    <template #body>
      <ul v-if="shown?.details?.length" class="mb-4 space-y-1 text-sm">
        <li v-for="(detail, index) in shown.details" :key="index" class="truncate" :title="detail">{{ detail }}</li>
      </ul>
      <div class="flex justify-end gap-2">
        <UButton label="Cancel" variant="ghost" color="neutral" @click="open = false" />
        <UButton :label="shown?.confirm" :color="shown?.color" @click="request?.answer(true)" />
      </div>
    </template>
  </UModal>
</template>
