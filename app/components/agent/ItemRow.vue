<script setup lang="ts">
import { shownName } from '@core/agents/agent'
import { awaitsYou, itemOutcome, type Item } from '@core/agents/reports'
import { itemDetail } from '@core/views/agentList'
import { ITEM_ANSWER_BADGES } from '~/lib/badges'

/** One item under its report: whether it awaits the user or how they answered, its title, and what and where it is. */
const props = defineProps<{ item: Item; selected: boolean }>()

const { findThread } = useWorkspace()
const { agents } = usePreferences()

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)

const awaits = computed(() => awaitsYou(props.item))
const outcome = computed(() => itemOutcome(props.item))
const badge = computed(() => outcome.value && ITEM_ANSWER_BADGES[outcome.value])
const detail = computed(() => itemDetail(props.item, findThread, agent => shownName(agent, agents.value)))

const rowClass = computed(() => [
  props.selected ? 'list-item-selected' : 'hover:bg-elevated/50',
  { 'opacity-60': outcome.value === 'dismiss' },
])
const detailClass = computed(() => (detail.value.disagrees ? 'text-caution' : 'text-muted'))
const titleClass = computed(() => (awaits.value ? 'font-medium text-highlighted' : 'text-toned'))
</script>

<template>
  <button
    ref="root"
    type="button"
    class="flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors"
    :class="rowClass"
    :aria-current="selected ? 'true' : undefined"
  >
    <!-- As tall as the title's first line, and there without a mark too, so the titles line up. -->
    <span class="flex h-5 w-3.5 shrink-0 items-center justify-center">
      <UnreadDot v-if="awaits" label="Needs your decision" />
      <UIcon v-else-if="badge" :name="badge.icon" class="size-3.5" :class="badge.text" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="flex gap-1.5" :class="titleClass">
        <span v-if="item.important" class="font-semibold" role="img" aria-label="Important">!</span>
        <span class="line-clamp-2">{{ item.title }}</span>
      </span>
      <span
        v-if="detail.text"
        class="mt-0.5 block truncate"
        :class="detailClass"
        >{{ detail.text }}</span
      >
    </span>
  </button>
</template>
