<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import type { QuestionRow } from '@core/views/questionList'

/** One question in Agent › Questions: what was asked first, and what about. */
const props = defineProps<{ row: QuestionRow; selected: boolean }>()

const now = useNow()

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)

const ago = computed(() => shortAgo(props.row.at, now.value))
</script>

<template>
  <button
    ref="root"
    type="button"
    class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    :aria-current="selected ? 'true' : undefined"
  >
    <span class="flex items-start gap-1.5">
      <UnreadDot v-if="row.unread" class="mt-1.75" />
      <span class="line-clamp-2" :class="row.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'">
        {{ row.question }}
      </span>
    </span>
    <span class="mt-0.5 flex items-center gap-2 text-muted">
      <span class="flex-1 truncate">{{ row.about }}</span>
      <time :datetime="row.at" class="shrink-0 tabular-nums">{{ ago }}</time>
    </span>
  </button>
</template>
