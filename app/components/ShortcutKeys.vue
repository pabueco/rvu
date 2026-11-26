<script setup lang="ts">
import { formatForDisplay, type RegisterableHotkey } from '@tanstack/vue-hotkeys'
import type { ShortcutKeys } from '~/lib/shortcuts'

const props = defineProps<{ keys: ShortcutKeys; size?: 'sm' | 'md' | 'lg' }>()

const steps = computed(() =>
  (Array.isArray(props.keys) ? props.keys : [props.keys]).map(key => formatForDisplay(key as RegisterableHotkey)),
)
</script>

<template>
  <span class="inline-flex items-center gap-1 text-xs text-dimmed">
    <template v-for="(step, index) in steps" :key="index">
      <span v-if="index">then</span>
      <UKbd :value="step" :size="size" />
    </template>
  </span>
</template>
