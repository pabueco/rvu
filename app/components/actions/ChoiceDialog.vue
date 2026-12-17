<script setup lang="ts">
import { keepMovedFocus } from '~/lib/keepMovedFocus'
import type { Choice } from './choice'

// Asks where something goes before it can start: a list of places, and Cancel.
defineProps<{ title: string; description: string; choices: Choice[] }>()

const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <UModal v-model:open="open" :title="title" :description="description" :content="{ onCloseAutoFocus: keepMovedFocus }">
    <template #body>
      <ul class="space-y-1.5">
        <li v-for="choice in choices" :key="choice.key">
          <UButton
            :icon="choice.icon"
            :label="choice.label"
            size="lg"
            variant="soft"
            color="neutral"
            block
            class="justify-start"
            @click="choice.pick"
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
