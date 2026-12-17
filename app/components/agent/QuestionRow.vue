<script setup lang="ts">
import type { Conversation } from '@core/agents/conversation'
import { shortAgo } from '@core/domain/preview'
import { questionRow } from '@core/views/agentList'

/** One question about a comment or lines: what was asked first, and what about. */
const props = defineProps<{ conversation: Conversation; selected: boolean }>()

const { findThread } = useWorkspace()
const now = useNow()

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)

const row = computed(() => questionRow(props.conversation, findThread))
const ago = computed(() => shortAgo(row.value.at, now.value))
</script>

<template>
  <button
    ref="root"
    type="button"
    class="flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    :aria-current="selected ? 'true' : undefined"
  >
    <!-- Where a report has its chevron, so their titles line up. -->
    <span class="flex h-5 w-3.5 shrink-0 items-center justify-center">
      <UnreadDot v-if="row.unread" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="line-clamp-2" :class="row.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'">
        {{ row.question }}
      </span>
      <span class="mt-0.5 flex items-center gap-2 text-muted">
        <span class="flex-1 truncate">{{ row.about }}</span>
        <time :datetime="row.at" class="shrink-0 tabular-nums">{{ ago }}</time>
      </span>
    </span>
  </button>
</template>
