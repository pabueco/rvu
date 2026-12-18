<script setup lang="ts">
import type { ThreadResult } from '@core/views/prSearch'
import { THREAD_OUTCOME_BADGES } from '~/lib/badges'

/** A thread with matches: where it is and who wrote in it, its first matching comment, and how many matches. */
const props = defineProps<{ thread: ThreadResult; selected: boolean }>()

const { currentSubject } = useWorkspace()

const icon = computed(() => {
  if (props.thread.resolved) return THREAD_OUTCOME_BADGES.resolved.icon
  return props.thread.place === 'Description' ? 'i-lucide-file-text' : 'i-lucide-message-square'
})

/** "#124 · deliver.ts:41 · sam, mara · resolved", the number only on a stack page, which shows several PRs. */
const heading = computed(() => {
  const { prNumber, place, people, resolved } = props.thread
  const parts = [currentSubject.value?.kind === 'stack' ? `#${prNumber}` : null, place, people.join(', ')]
  if (resolved) parts.push('resolved')
  return parts.filter(Boolean).join(' · ')
})

const rowClass = computed(() => [
  props.selected ? 'list-item-selected' : 'hover:bg-elevated/50',
  { 'opacity-60': props.thread.resolved },
])
</script>

<template>
  <button
    type="button"
    class="flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-sm"
    :class="rowClass"
    :aria-current="selected ? 'true' : undefined"
  >
    <UIcon :name="icon" class="mt-0.5 size-4 shrink-0 text-muted" />
    <span class="min-w-0 flex-1">
      <span class="flex gap-2">
        <span class="min-w-0 flex-1 truncate text-toned">{{ heading }}</span>
        <span class="shrink-0 text-xs/5 text-dimmed">{{ thread.count }}</span>
      </span>
      <MarkedText class="block truncate text-muted" :text="thread.snippet.text" :spans="thread.snippet.spans" />
    </span>
  </button>
</template>
