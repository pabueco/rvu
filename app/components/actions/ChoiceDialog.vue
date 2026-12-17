<script setup lang="ts">
import { keepMovedFocus } from '~/lib/keepMovedFocus'

// Asks for one of a few ways to go on, which `choose` in `useAppDialogs` opens.
const { choiceRequest: request } = useAppDialogs()
const shown = useShownRequest(request)

const open = computed({
  get: () => request.value !== null,
  set: isOpen => {
    if (!isOpen) request.value?.answer(null)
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
      <ul class="space-y-1.5">
        <li v-for="(choice, index) in shown?.choices" :key="index">
          <UButton
            :icon="choice.icon"
            :label="choice.label"
            size="lg"
            variant="soft"
            color="neutral"
            block
            class="justify-start"
            @click="request?.answer(choice)"
          >
            <template v-if="choice.folder || choice.note" #trailing>
              <span
                class="ms-auto min-w-0 truncate ps-4 text-xs font-normal text-muted"
                :class="{ 'font-mono': choice.folder }"
              >
                {{ choice.folder ?? choice.note }}
              </span>
            </template>
          </UButton>
        </li>
      </ul>
      <div class="mt-4 flex justify-end">
        <UButton label="Cancel" variant="ghost" color="neutral" @click="open = false" />
      </div>
    </template>
  </UModal>
</template>
