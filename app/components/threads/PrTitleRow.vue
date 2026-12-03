<script setup lang="ts">
import { capitalizeFirst } from '@core/domain/words'

const props = defineProps<{ title: string; capitalize: boolean; unread?: boolean }>()
const shownTitle = computed(() => (props.capitalize ? capitalizeFirst(props.title) : props.title))
</script>

<template>
  <span class="flex items-center gap-1.5 leading-tight">
    <slot name="icon" />
    <UnreadDot v-if="unread" />
    <span class="truncate" :class="unread ? 'font-semibold text-highlighted' : 'text-default'">{{ shownTitle }}</span>
    <slot />
  </span>
</template>
