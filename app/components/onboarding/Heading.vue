<script setup lang="ts">
// The setup panels' top line: the app icon beside the step's title.
import appIcon from '~~/src-tauri/icons/128x128.png'

defineProps<{ title: string; description?: string }>()
</script>

<template>
  <div class="flex items-center gap-2">
    <img :src="appIcon" alt="" class="size-9 shrink-0" />
    <div class="min-w-0">
      <h2 class="font-semibold text-highlighted">{{ title }}</h2>
      <p v-if="description" class="truncate text-sm text-muted">{{ description }}</p>
    </div>
  </div>
</template>
