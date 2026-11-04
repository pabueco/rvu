<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'

const props = defineProps<{ pr: PullRequest, unread?: boolean }>()
const { titleParser } = useWorkspace()

const parsed = computed(() => titleParser.value(props.pr.title))
</script>

<template>
  <span class="flex items-center gap-1.5 text-[13px] leading-tight">
    <slot name="icon" />
    <span v-if="unread" class="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Unread" role="img" />
    <span
      class="truncate"
      :class="[unread ? 'font-semibold text-highlighted' : 'text-default', { 'first-letter:uppercase': parsed.type }]"
    >{{ parsed.description }}</span>
    <span class="shrink-0 text-xs text-dimmed tabular-nums">#{{ pr.number }}</span>
    <slot />
  </span>
</template>
